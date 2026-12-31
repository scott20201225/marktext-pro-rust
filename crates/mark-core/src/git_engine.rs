use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use git2::{
    BranchType, Cred, DiffOptions, FetchOptions, IndexAddOption, PushOptions, RemoteCallbacks,
    Repository, ResetType, Signature, StatusOptions, StatusShow,
};
use serde::{Deserialize, Serialize};

use crate::error::{CoreError, CoreResult};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum FileChangeKind {
    Added,
    Modified,
    Deleted,
    Renamed,
    Untracked,
    Conflicted,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitChangedFile {
    pub path: String,
    pub status: FileChangeKind,
    pub staged: bool,
    pub unstaged: bool,
    pub old_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitBranchInfo {
    pub name: String,
    pub is_remote: bool,
    pub is_current: bool,
    pub upstream: Option<String>,
    pub ahead: usize,
    pub behind: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitItem {
    pub sha: String,
    pub short_sha: String,
    pub summary: String,
    pub body: String,
    pub author_name: String,
    pub author_email: String,
    pub timestamp: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitRemoteInfo {
    pub name: String,
    pub url: String,
    pub push_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStashEntry {
    pub index: usize,
    pub message: String,
    pub sha: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitDiffResult {
    pub path: String,
    pub is_binary: bool,
    pub additions: usize,
    pub deletions: usize,
    pub unified_diff: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitRepoSummary {
    pub root: String,
    pub current_branch: String,
    pub head_sha: Option<String>,
    pub changes: Vec<GitChangedFile>,
    pub remotes: Vec<GitRemoteInfo>,
    pub ahead: usize,
    pub behind: usize,
    pub has_conflicts: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitRawExecResult {
    pub exit_code: i32,
    pub stdout_base64: String,
    pub stderr_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GitCredentials {
    pub username: Option<String>,
    pub password_or_token: Option<String>,
    pub ssh_private_key_path: Option<String>,
    pub ssh_passphrase: Option<String>,
}

pub struct GitEngine;

impl GitEngine {
    pub fn discover_repo(path: impl AsRef<Path>) -> CoreResult<PathBuf> {
        let repo = Repository::discover(path.as_ref())
            .map_err(|e| CoreError::Git(format!("Not a git repository: {e}")))?;
        repo.workdir()
            .map(Path::to_path_buf)
            .ok_or_else(|| CoreError::Git("Bare repository has no workdir".into()))
    }

    pub fn init_repo(path: impl AsRef<Path>) -> CoreResult<PathBuf> {
        let repo = Repository::init(path.as_ref())
            .map_err(|e| CoreError::Git(format!("git init failed: {e}")))?;
        repo.workdir()
            .map(Path::to_path_buf)
            .ok_or_else(|| CoreError::Git("Initialized bare repo".into()))
    }

    pub fn summary(repo_path: impl AsRef<Path>) -> CoreResult<GitRepoSummary> {
        let repo = open_repo(repo_path)?;
        let root = repo
            .workdir()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default();

        // Use gix when available for fast read-only head/branch probe, falling back cleanly to git2.
        let (current_branch, head_sha) = match repo.head() {
            Ok(head) => {
                let name = head.shorthand().unwrap_or("HEAD").to_string();
                let sha = head.target().map(|oid| oid.to_string());
                (name, sha)
            }
            Err(_) => ("main".to_string(), None),
        };

        let (ahead, behind) = Self::head_ahead_behind(&repo).unwrap_or((0, 0));
        let changes = Self::status_internal(&repo)?;
        let has_conflicts = changes.iter().any(|c| c.status == FileChangeKind::Conflicted);
        let remotes = Self::remotes_internal(&repo)?;

        Ok(GitRepoSummary {
            root,
            current_branch,
            head_sha,
            changes,
            remotes,
            ahead,
            behind,
            has_conflicts,
        })
    }

    fn head_ahead_behind(repo: &Repository) -> Option<(usize, usize)> {
        let head = repo.head().ok()?;
        if !head.is_branch() {
            return None;
        }
        let local_oid = head.target()?;
        let branch_name = head.shorthand().ok()?;
        let branch = repo.find_branch(branch_name, BranchType::Local).ok()?;
        let upstream = branch.upstream().ok()?;
        let upstream_oid = upstream.get().target()?;
        repo.graph_ahead_behind(local_oid, upstream_oid).ok()
    }

    fn status_internal(repo: &Repository) -> CoreResult<Vec<GitChangedFile>> {
        let mut opts = StatusOptions::new();
        opts.show(StatusShow::IndexAndWorkdir)
            .include_untracked(true)
            .recurse_untracked_dirs(true)
            .renames_head_to_index(true);

        let statuses = repo
            .statuses(Some(&mut opts))
            .map_err(|e| CoreError::Git(format!("git status failed: {e}")))?;

        let mut list = Vec::with_capacity(statuses.len());
        for entry in statuses.iter() {
            let st = entry.status();
            let path = entry.path().unwrap_or_default().to_string();
            if path.is_empty() {
                continue;
            }
            let staged = st.intersects(
                git2::Status::INDEX_NEW
                    | git2::Status::INDEX_MODIFIED
                    | git2::Status::INDEX_DELETED
                    | git2::Status::INDEX_RENAMED
                    | git2::Status::INDEX_TYPECHANGE,
            );
            let unstaged = st.intersects(
                git2::Status::WT_NEW
                    | git2::Status::WT_MODIFIED
                    | git2::Status::WT_DELETED
                    | git2::Status::WT_RENAMED
                    | git2::Status::WT_TYPECHANGE,
            );

            let kind = if st.is_conflicted() {
                FileChangeKind::Conflicted
            } else if st.is_wt_new() && !staged {
                FileChangeKind::Untracked
            } else if st.is_index_new() {
                FileChangeKind::Added
            } else if st.is_index_deleted() || st.is_wt_deleted() {
                FileChangeKind::Deleted
            } else if st.is_index_renamed() || st.is_wt_renamed() {
                FileChangeKind::Renamed
            } else {
                FileChangeKind::Modified
            };

            let old_path = entry
                .head_to_index()
                .and_then(|d| d.old_file().path().map(|p| p.to_string_lossy().into_owned()))
                .filter(|old| old != &path);

            list.push(GitChangedFile {
                path,
                status: kind,
                staged,
                unstaged,
                old_path,
            });
        }
        Ok(list)
    }

    pub fn diff_file(
        repo_path: impl AsRef<Path>,
        rel_path: &str,
        staged: bool,
    ) -> CoreResult<GitDiffResult> {
        let repo = open_repo(repo_path)?;
        let mut opts = DiffOptions::new();
        opts.pathspec(rel_path)
            .map_err(|e| CoreError::Git(format!("diff pathspec failed: {e}")))?
            .include_untracked(true)
            .recurse_untracked_dirs(true)
            .show_untracked_content(true);

        let diff = if staged {
            let head_tree = repo.head().ok().and_then(|h| h.peel_to_tree().ok());
            repo.diff_tree_to_index(head_tree.as_ref(), None, Some(&mut opts))
        } else {
            repo.diff_index_to_workdir(None, Some(&mut opts))
        }
        .map_err(|e| CoreError::Git(format!("diff failed: {e}")))?;

        let stats = diff
            .stats()
            .map_err(|e| CoreError::Git(format!("diff stats failed: {e}")))?;
        let mut is_binary = false;
        let mut text = String::new();
        diff.print(git2::DiffFormat::Patch, |delta, _hunk, line| {
            if delta.flags().is_binary() {
                is_binary = true;
            }
            let prefix = match line.origin() {
                '+' | '-' | ' ' => Some(line.origin()),
                _ => None,
            };
            if let Some(ch) = prefix {
                text.push(ch);
            }
            text.push_str(&String::from_utf8_lossy(line.content()));
            true
        })
        .map_err(|e| CoreError::Git(format!("diff print failed: {e}")))?;

        Ok(GitDiffResult {
            path: rel_path.to_string(),
            is_binary,
            additions: stats.insertions(),
            deletions: stats.deletions(),
            unified_diff: text,
        })
    }

    pub fn stage_files(repo_path: impl AsRef<Path>, paths: &[String]) -> CoreResult<()> {
        let repo = open_repo(repo_path)?;
        let mut index = repo
            .index()
            .map_err(|e| CoreError::Git(format!("open index failed: {e}")))?;
        if paths.is_empty() {
            index
                .add_all(["*"].iter(), IndexAddOption::DEFAULT, None)
                .map_err(|e| CoreError::Git(format!("stage all failed: {e}")))?;
        } else {
            for rel in paths {
                let abs = repo.workdir().map(|w| w.join(rel));
                if abs.as_ref().is_some_and(|p| p.exists()) {
                    index
                        .add_path(Path::new(rel))
                        .map_err(|e| CoreError::Git(format!("stage {rel} failed: {e}")))?;
                } else {
                    let _ = index.remove_path(Path::new(rel));
                }
            }
        }
        index
            .write()
            .map_err(|e| CoreError::Git(format!("write index failed: {e}")))
    }

    pub fn unstage_files(repo_path: impl AsRef<Path>, paths: &[String]) -> CoreResult<()> {
        let repo = open_repo(repo_path)?;
        if let Ok(head) = repo.head().and_then(|h| h.peel_to_commit()) {
            let obj = head.as_object();
            if paths.is_empty() {
                repo.reset(obj, ResetType::Mixed, None)
                    .map_err(|e| CoreError::Git(format!("unstage all failed: {e}")))?;
            } else {
                repo.reset_default(Some(obj), paths.iter().map(String::as_str))
                    .map_err(|e| CoreError::Git(format!("unstage failed: {e}")))?;
            }
        } else {
            let mut index = repo
                .index()
                .map_err(|e| CoreError::Git(format!("open index failed: {e}")))?;
            for rel in paths {
                let _ = index.remove_path(Path::new(rel));
            }
            index
                .write()
                .map_err(|e| CoreError::Git(format!("write index failed: {e}")))?;
        }
        Ok(())
    }

    pub fn discard_changes(repo_path: impl AsRef<Path>, paths: &[String]) -> CoreResult<()> {
        let repo = open_repo(&repo_path)?;
        let workdir = repo
            .workdir()
            .ok_or_else(|| CoreError::Git("Missing workdir".into()))?
            .to_path_buf();
        let statuses = Self::status_internal(&repo)?;
        for target in paths {
            if let Some(entry) = statuses.iter().find(|s| &s.path == target) {
                if entry.status == FileChangeKind::Untracked {
                    let abs = workdir.join(target);
                    if abs.is_dir() {
                        fs::remove_dir_all(&abs)?;
                    } else if abs.exists() {
                        fs::remove_file(&abs)?;
                    }
                    continue;
                }
            }
            let mut cb = git2::build::CheckoutBuilder::new();
            cb.force()
                .path(target)
                .map_err(|e| CoreError::Git(format!("discard pathspec {target} failed: {e}")))?;
            repo.checkout_index(None, Some(&mut cb))
                .map_err(|e| CoreError::Git(format!("discard {target} failed: {e}")))?;
        }
        Ok(())
    }

    pub fn commit(
        repo_path: impl AsRef<Path>,
        summary: &str,
        description: &str,
        author_name: Option<&str>,
        author_email: Option<&str>,
        amend: bool,
    ) -> CoreResult<String> {
        let clean_summary = summary.trim();
        if clean_summary.is_empty() {
            return Err(CoreError::InvalidInput("Commit summary cannot be empty".into()));
        }
        let repo = open_repo(repo_path)?;
        let sig = resolve_signature(&repo, author_name, author_email)?;
        let mut index = repo
            .index()
            .map_err(|e| CoreError::Git(format!("open index failed: {e}")))?;
        let tree_oid = index
            .write_tree()
            .map_err(|e| CoreError::Git(format!("write tree failed: {e}")))?;
        let tree = repo
            .find_tree(tree_oid)
            .map_err(|e| CoreError::Git(format!("find tree failed: {e}")))?;

        let message = if description.trim().is_empty() {
            clean_summary.to_string()
        } else {
            format!("{clean_summary}\n\n{}", description.trim())
        };

        let head_commit = repo.head().ok().and_then(|h| h.peel_to_commit().ok());
        let oid = if amend {
            let current = head_commit
                .as_ref()
                .ok_or_else(|| CoreError::Git("Cannot amend without an existing commit".into()))?;
            current
                .amend(Some("HEAD"), Some(&sig), Some(&sig), None, Some(&message), Some(&tree))
                .map_err(|e| CoreError::Git(format!("commit amend failed: {e}")))?
        } else {
            let parents: Vec<&git2::Commit<'_>> = head_commit.iter().collect();
            repo.commit(Some("HEAD"), &sig, &sig, &message, &tree, &parents)
                .map_err(|e| CoreError::Git(format!("commit failed: {e}")))?
        };
        Ok(oid.to_string())
    }

    pub fn log(repo_path: impl AsRef<Path>, limit: usize) -> CoreResult<Vec<GitCommitItem>> {
        let repo = open_repo(repo_path)?;
        let mut revwalk = repo
            .revwalk()
            .map_err(|e| CoreError::Git(format!("revwalk failed: {e}")))?;
        if revwalk.push_head().is_err() {
            return Ok(Vec::new());
        }
        let _ = revwalk.set_sorting(git2::Sort::TIME);

        let mut items = Vec::new();
        for oid_res in revwalk.take(limit.max(1)) {
            let oid = oid_res.map_err(|e| CoreError::Git(format!("revwalk entry failed: {e}")))?;
            let commit = repo
                .find_commit(oid)
                .map_err(|e| CoreError::Git(format!("find commit failed: {e}")))?;
            let sha = oid.to_string();
            let short_sha = sha.chars().take(8).collect();
            let full_msg = commit.message().unwrap_or_default();
            let (summary, body) = match full_msg.split_once("\n\n") {
                Some((s, b)) => (s.trim().to_string(), b.trim().to_string()),
                None => (
                    commit
                        .summary()
                        .ok()
                        .flatten()
                        .unwrap_or_default()
                        .to_string(),
                    String::new(),
                ),
            };
            items.push(GitCommitItem {
                sha,
                short_sha,
                summary,
                body,
                author_name: commit.author().name().unwrap_or_default().to_string(),
                author_email: commit.author().email().unwrap_or_default().to_string(),
                timestamp: commit.time().seconds(),
            });
        }
        Ok(items)
    }

    pub fn branches(repo_path: impl AsRef<Path>) -> CoreResult<Vec<GitBranchInfo>> {
        let repo = open_repo(repo_path)?;
        let mut list = Vec::new();
        for branch_type in [BranchType::Local, BranchType::Remote] {
            let iter = repo
                .branches(Some(branch_type))
                .map_err(|e| CoreError::Git(format!("list branches failed: {e}")))?;
            for item in iter.flatten() {
                let (branch, _) = item;
                let name = branch
                    .name()
                    .ok()
                    .unwrap_or_default()
                    .to_string();
                if name.is_empty() || name.ends_with("/HEAD") {
                    continue;
                }
                let is_remote = branch_type == BranchType::Remote;
                let is_current = !is_remote && branch.is_head();
                let upstream = branch
                    .upstream()
                    .ok()
                    .and_then(|u| u.name().ok().map(str::to_string));
                let (ahead, behind) = if !is_remote {
                    if let (Some(l), Some(u_oid)) = (
                        branch.get().target(),
                        branch.upstream().ok().and_then(|u| u.get().target()),
                    ) {
                        repo.graph_ahead_behind(l, u_oid).unwrap_or((0, 0))
                    } else {
                        (0, 0)
                    }
                } else {
                    (0, 0)
                };
                list.push(GitBranchInfo {
                    name,
                    is_remote,
                    is_current,
                    upstream,
                    ahead,
                    behind,
                });
            }
        }
        Ok(list)
    }

    pub fn create_branch(
        repo_path: impl AsRef<Path>,
        name: &str,
        checkout: bool,
    ) -> CoreResult<()> {
        let repo = open_repo(&repo_path)?;
        let head_commit = repo
            .head()
            .and_then(|h| h.peel_to_commit())
            .map_err(|e| CoreError::Git(format!("Cannot create branch without HEAD commit: {e}")))?;
        repo.branch(name, &head_commit, false)
            .map_err(|e| CoreError::Git(format!("create branch {name} failed: {e}")))?;
        if checkout {
            Self::checkout_branch(repo_path, name, false)?;
        }
        Ok(())
    }

    pub fn checkout_branch(
        repo_path: impl AsRef<Path>,
        name: &str,
        smart_stash: bool,
    ) -> CoreResult<()> {
        let mut repo = open_repo(&repo_path)?;
        let mut did_stash = false;
        if smart_stash && !Self::status_internal(&repo)?.is_empty() {
            let sig = resolve_signature(&repo, None, None)?;
            if repo
                .stash_save(&sig, &format!("marktextpro-smart-checkout:{name}"), None)
                .is_ok()
            {
                did_stash = true;
            }
        }

        let refname = format!("refs/heads/{name}");
        {
            let obj = repo
                .revparse_single(&refname)
                .map_err(|e| CoreError::Git(format!("find branch {name} failed: {e}")))?;
            repo.checkout_tree(&obj, None)
                .map_err(|e| CoreError::Git(format!("checkout tree {name} failed: {e}")))?;
        }
        repo.set_head(&refname)
            .map_err(|e| CoreError::Git(format!("set HEAD {name} failed: {e}")))?;

        if did_stash {
            repo.stash_pop(0, None)
                .map_err(|e| CoreError::Git(format!("restore smart stash failed: {e}")))?;
        }
        Ok(())
    }

    pub fn delete_branch(repo_path: impl AsRef<Path>, name: &str, force: bool) -> CoreResult<()> {
        let repo = open_repo(repo_path)?;
        let mut branch = repo
            .find_branch(name, BranchType::Local)
            .map_err(|e| CoreError::Git(format!("find branch {name} failed: {e}")))?;
        if branch.is_head() {
            return Err(CoreError::Git("Cannot delete currently checked-out branch".into()));
        }
        if force {
            let ref_path = format!("refs/heads/{name}");
            repo.find_reference(&ref_path)
                .and_then(|mut r| r.delete())
                .map_err(|e| CoreError::Git(format!("force delete {name} failed: {e}")))?;
        } else {
            branch
                .delete()
                .map_err(|e| CoreError::Git(format!("delete branch {name} failed: {e}")))?;
        }
        Ok(())
    }

    pub fn stash_list(repo_path: impl AsRef<Path>) -> CoreResult<Vec<GitStashEntry>> {
        let mut repo = open_repo(repo_path)?;
        let mut entries = Vec::new();
        repo.stash_foreach(|index, message, oid| {
            entries.push(GitStashEntry {
                index,
                message: message.to_string(),
                sha: oid.to_string(),
            });
            true
        })
        .map_err(|e| CoreError::Git(format!("list stash failed: {e}")))?;
        Ok(entries)
    }

    pub fn stash_save(repo_path: impl AsRef<Path>, message: &str) -> CoreResult<()> {
        let mut repo = open_repo(repo_path)?;
        let sig = resolve_signature(&repo, None, None)?;
        repo.stash_save(&sig, message, Some(git2::StashFlags::INCLUDE_UNTRACKED))
            .map_err(|e| CoreError::Git(format!("stash save failed: {e}")))?;
        Ok(())
    }

    pub fn stash_pop(repo_path: impl AsRef<Path>, index: usize) -> CoreResult<()> {
        let mut repo = open_repo(repo_path)?;
        repo.stash_pop(index, None)
            .map_err(|e| CoreError::Git(format!("stash pop failed: {e}")))
    }

    fn remotes_internal(repo: &Repository) -> CoreResult<Vec<GitRemoteInfo>> {
        let names = repo
            .remotes()
            .map_err(|e| CoreError::Git(format!("list remotes failed: {e}")))?;
        let mut out = Vec::new();
        for name in names.iter().flatten() {
            if let Ok(remote) = repo.find_remote(name) {
                out.push(GitRemoteInfo {
                    name: name.to_string(),
                    url: remote.url().ok().unwrap_or_default().to_string(),
                    push_url: remote.pushurl().ok().flatten().map(str::to_string),
                });
            }
        }
        Ok(out)
    }

    pub fn add_remote(repo_path: impl AsRef<Path>, name: &str, url: &str) -> CoreResult<()> {
        let repo = open_repo(repo_path)?;
        repo.remote(name, url)
            .map_err(|e| CoreError::Git(format!("add remote {name} failed: {e}")))?;
        Ok(())
    }

    pub fn fetch(
        repo_path: impl AsRef<Path>,
        remote_name: &str,
        creds: Option<&GitCredentials>,
    ) -> CoreResult<()> {
        let repo = open_repo(repo_path)?;
        let mut remote = repo
            .find_remote(remote_name)
            .map_err(|e| CoreError::Git(format!("find remote {remote_name} failed: {e}")))?;
        let mut fo = FetchOptions::new();
        fo.remote_callbacks(build_callbacks(creds));
        remote
            .fetch(&[] as &[&str], Some(&mut fo), None)
            .map_err(|e| CoreError::Git(format!("fetch {remote_name} failed: {e}")))
    }

    pub fn push(
        repo_path: impl AsRef<Path>,
        remote_name: &str,
        branch_name: &str,
        force: bool,
        creds: Option<&GitCredentials>,
    ) -> CoreResult<()> {
        let repo = open_repo(repo_path)?;
        let mut remote = repo
            .find_remote(remote_name)
            .map_err(|e| CoreError::Git(format!("find remote {remote_name} failed: {e}")))?;
        let refspec = if force {
            format!("+refs/heads/{branch_name}:refs/heads/{branch_name}")
        } else {
            format!("refs/heads/{branch_name}:refs/heads/{branch_name}")
        };
        let mut po = PushOptions::new();
        po.remote_callbacks(build_callbacks(creds));
        remote
            .push(&[&refspec], Some(&mut po))
            .map_err(|e| CoreError::Git(format!("push {remote_name}/{branch_name} failed: {e}")))
    }

    pub fn clone_repo(
        url: &str,
        target_dir: impl AsRef<Path>,
        creds: Option<&GitCredentials>,
    ) -> CoreResult<PathBuf> {
        let target = target_dir.as_ref();
        let mut fo = FetchOptions::new();
        fo.remote_callbacks(build_callbacks(creds));
        let mut builder = git2::build::RepoBuilder::new();
        builder.fetch_options(fo);
        let repo = builder
            .clone(url, target)
            .map_err(|e| CoreError::Git(format!("clone failed: {e}")))?;
        Ok(repo
            .workdir()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| target.to_path_buf()))
    }

    pub fn pull(
        repo_path: impl AsRef<Path>,
        remote_name: &str,
        branch_name: &str,
        creds: Option<&GitCredentials>,
    ) -> CoreResult<String> {
        let repo = open_repo(repo_path)?;
        let mut remote = repo
            .find_remote(remote_name)
            .map_err(|e| CoreError::Git(format!("find remote {remote_name} failed: {e}")))?;
        let mut fo = FetchOptions::new();
        fo.remote_callbacks(build_callbacks(creds));
        remote
            .fetch(&[branch_name], Some(&mut fo), None)
            .map_err(|e| CoreError::Git(format!("fetch during pull failed: {e}")))?;

        let fetch_head = repo
            .find_reference("FETCH_HEAD")
            .map_err(|e| CoreError::Git(format!("FIND FETCH_HEAD failed: {e}")))?;
        let fetch_commit = repo
            .reference_to_annotated_commit(&fetch_head)
            .map_err(|e| CoreError::Git(format!("resolve FETCH_HEAD failed: {e}")))?;

        let (analysis, _) = repo
            .merge_analysis(&[&fetch_commit])
            .map_err(|e| CoreError::Git(format!("merge analysis failed: {e}")))?;

        if analysis.is_up_to_date() {
            return Ok("Already up to date".to_string());
        }
        if analysis.is_fast_forward() {
            let refname = format!("refs/heads/{branch_name}");
            let mut reference = repo
                .find_reference(&refname)
                .map_err(|e| CoreError::Git(format!("find ref {refname} failed: {e}")))?;
            reference
                .set_target(fetch_commit.id(), "Fast-Forward pull")
                .map_err(|e| CoreError::Git(format!("fast-forward ref failed: {e}")))?;
            repo.set_head(&refname)
                .map_err(|e| CoreError::Git(format!("set head failed: {e}")))?;
            let mut co = git2::build::CheckoutBuilder::new();
            co.safe();
            repo.checkout_head(Some(&mut co))
                .map_err(|e| CoreError::Git(format!("checkout head failed: {e}")))?;
            return Ok("Fast-forward merged".to_string());
        }
        if analysis.is_normal() {
            let head_commit = repo
                .reference_to_annotated_commit(
                    &repo
                        .head()
                        .map_err(|e| CoreError::Git(format!("read HEAD failed: {e}")))?,
                )
                .map_err(|e| CoreError::Git(format!("HEAD commit failed: {e}")))?;
            repo.merge(&[&fetch_commit], None, None)
                .map_err(|e| CoreError::Git(format!("merge failed: {e}")))?;
            if repo
                .index()
                .map_err(|e| CoreError::Git(e.to_string()))?
                .has_conflicts()
            {
                return Err(CoreError::Git(
                    "Pull produced merge conflicts; please resolve them before committing".into(),
                ));
            }
            let sig = resolve_signature(&repo, None, None)?;
            let mut index = repo.index().map_err(|e| CoreError::Git(e.to_string()))?;
            let tree_id = index.write_tree().map_err(|e| CoreError::Git(e.to_string()))?;
            let tree = repo.find_tree(tree_id).map_err(|e| CoreError::Git(e.to_string()))?;
            let local_parent = repo
                .find_commit(head_commit.id())
                .map_err(|e| CoreError::Git(e.to_string()))?;
            let remote_parent = repo
                .find_commit(fetch_commit.id())
                .map_err(|e| CoreError::Git(e.to_string()))?;
            repo.commit(
                Some("HEAD"),
                &sig,
                &sig,
                &format!("Merge {remote_name}/{branch_name}"),
                &tree,
                &[&local_parent, &remote_parent],
            )
            .map_err(|e| CoreError::Git(format!("merge commit failed: {e}")))?;
            repo.cleanup_state()
                .map_err(|e| CoreError::Git(format!("cleanup merge state failed: {e}")))?;
            return Ok("Merged remote changes".to_string());
        }
        Err(CoreError::Git(
            "Unable to pull: repository is in an unsupported merge state".into(),
        ))
    }

    pub fn add_ignore_pattern(repo_path: impl AsRef<Path>, pattern: &str) -> CoreResult<()> {
        let root = Self::discover_repo(repo_path)?;
        let clean = pattern.trim();
        if clean.is_empty() {
            return Err(CoreError::InvalidInput("Empty gitignore pattern".into()));
        }
        let gi_path = root.join(".gitignore");
        let existing = if gi_path.exists() {
            fs::read_to_string(&gi_path)?
        } else {
            String::new()
        };
        if existing.lines().any(|l| l.trim() == clean) {
            return Ok(());
        }
        let mut next = existing;
        if !next.is_empty() && !next.ends_with('\n') {
            next.push('\n');
        }
        next.push_str(clean);
        next.push('\n');
        fs::write(gi_path, next)?;
        Ok(())
    }

    pub fn exec_raw(
        args: &[String],
        cwd: &str,
        env_overrides: Option<&BTreeMap<String, String>>,
        stdin_base64: Option<&str>,
        github_token: Option<&str>,
    ) -> CoreResult<GitRawExecResult> {
        let mut cmd = Command::new("git");
        if let Some(tok) = github_token.filter(|s| !s.trim().is_empty()) {
            let basic = BASE64.encode(format!("x-access-token:{tok}"));
            cmd.arg("-c")
                .arg(format!("http.https://github.com/.extraheader=AUTHORIZATION: basic {basic}"));
        }
        cmd.args(args);
        if !cwd.trim().is_empty() && Path::new(cwd).exists() {
            cmd.current_dir(cwd);
        }
        cmd.env("GIT_TERMINAL_PROMPT", "0");
        cmd.env("GCM_INTERACTIVE", "never");
        if let Some(envs) = env_overrides {
            for (k, v) in envs {
                if k.starts_with("GIT_ASKPASS") || k.starts_with("DESKTOP_TRAMPOLINE") {
                    continue;
                }
                if k == "GIT_CONFIG_PARAMETERS" && v.contains("credential.helper=desktop") {
                    continue;
                }
                cmd.env(k, v);
            }
        }
        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
        if stdin_base64.is_some() {
            cmd.stdin(Stdio::piped());
        } else {
            cmd.stdin(Stdio::null());
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| CoreError::Git(format!("Failed to spawn git binary: {e}")))?;

        if let Some(b64) = stdin_base64 {
            let bytes = BASE64
                .decode(b64)
                .map_err(|e| CoreError::InvalidInput(format!("Invalid stdinBase64: {e}")))?;
            if let Some(mut stdin_pipe) = child.stdin.take() {
                stdin_pipe.write_all(&bytes)?;
            }
        }

        let out = child
            .wait_with_output()
            .map_err(|e| CoreError::Git(format!("git process wait failed: {e}")))?;

        Ok(GitRawExecResult {
            exit_code: out.status.code().unwrap_or(1),
            stdout_base64: BASE64.encode(&out.stdout),
            stderr_base64: BASE64.encode(&out.stderr),
        })
    }
}

fn open_repo(path: impl AsRef<Path>) -> CoreResult<Repository> {
    Repository::discover(path.as_ref())
        .map_err(|e| CoreError::Git(format!("Cannot open git repo: {e}")))
}

fn resolve_signature<'a>(
    repo: &Repository,
    author_name: Option<&str>,
    author_email: Option<&str>,
) -> CoreResult<Signature<'a>> {
    if let (Some(n), Some(e)) = (author_name, author_email) {
        if !n.trim().is_empty() && !e.trim().is_empty() {
            return Signature::now(n.trim(), e.trim())
                .map_err(|err| CoreError::Git(format!("Invalid git signature: {err}")));
        }
    }
    repo.signature().or_else(|_| {
        Signature::now("MarkTextPro User", "user@marktextpro.local")
            .map_err(|err| CoreError::Git(format!("Fallback signature error: {err}")))
    })
}

fn build_callbacks<'a>(creds: Option<&'a GitCredentials>) -> RemoteCallbacks<'a> {
    let mut cb = RemoteCallbacks::new();
    cb.credentials(move |_url, username_from_url, allowed_types| {
        if let Some(c) = creds {
            if allowed_types.is_ssh_key() {
                if let Some(key_path) = &c.ssh_private_key_path {
                    return Cred::ssh_key(
                        username_from_url.unwrap_or("git"),
                        None,
                        Path::new(key_path),
                        c.ssh_passphrase.as_deref(),
                    );
                }
            }
            if allowed_types.is_user_pass_plaintext() {
                if let Some(token) = &c.password_or_token {
                    let user = c.username.as_deref().or(username_from_url).unwrap_or("git");
                    return Cred::userpass_plaintext(user, token);
                }
            }
        }
        if allowed_types.is_ssh_key() {
            if let Ok(c) = Cred::ssh_key_from_agent(username_from_url.unwrap_or("git")) {
                return Ok(c);
            }
        }
        Cred::default()
    });
    cb
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn full_local_git_workflow_init_stage_commit_branch_diff_stash() {
        let dir = tempdir().unwrap();
        let root = GitEngine::init_repo(dir.path()).unwrap();
        let file = root.join("readme.md");
        fs::write(&file, "# Initial\n").unwrap();

        let sum0 = GitEngine::summary(&root).unwrap();
        assert_eq!(sum0.changes.len(), 1);
        assert_eq!(sum0.changes[0].status, FileChangeKind::Untracked);

        GitEngine::stage_files(&root, &["readme.md".into()]).unwrap();
        let sha1 = GitEngine::commit(
            &root,
            "feat: initial note",
            "Created first markdown document",
            Some("ScottCheng"),
            Some("scott@example.com"),
            false,
        )
        .unwrap();
        assert!(!sha1.is_empty());

        fs::write(&file, "# Initial\n\nUpdated body\n").unwrap();
        let diff = GitEngine::diff_file(&root, "readme.md", false).unwrap();
        assert!(!diff.is_binary);
        assert!(diff.additions >= 1);
        assert!(diff.unified_diff.contains("Updated body"));

        GitEngine::stash_save(&root, "wip-note").unwrap();
        assert!(GitEngine::summary(&root).unwrap().changes.is_empty());
        assert_eq!(GitEngine::stash_list(&root).unwrap().len(), 1);

        GitEngine::stash_pop(&root, 0).unwrap();
        assert_eq!(GitEngine::summary(&root).unwrap().changes.len(), 1);

        GitEngine::create_branch(&root, "feature-ui", true).unwrap();
        let branches = GitEngine::branches(&root).unwrap();
        assert!(branches.iter().any(|b| b.name == "feature-ui" && b.is_current));

        let commits = GitEngine::log(&root, 10).unwrap();
        assert_eq!(commits.len(), 1);
        assert_eq!(commits[0].summary, "feat: initial note");

        GitEngine::add_ignore_pattern(&root, "*.log").unwrap();
        GitEngine::add_ignore_pattern(&root, "*.log").unwrap();
        let gi = fs::read_to_string(root.join(".gitignore")).unwrap();
        assert_eq!(gi.lines().filter(|l| *l == "*.log").count(), 1);
    }
}
