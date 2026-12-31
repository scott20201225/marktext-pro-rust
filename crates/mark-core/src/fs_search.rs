use std::fs;
use std::path::Path;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use grep_regex::RegexMatcherBuilder;
use grep_searcher::sinks::UTF8;
use grep_searcher::SearcherBuilder;
use ignore::WalkBuilder;
use serde::{Deserialize, Serialize};

use crate::error::{CoreError, CoreResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceNode {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub extension: String,
    #[serde(skip_serializing_if = "Vec::is_empty", default)]
    pub children: Vec<WorkspaceNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchMatch {
    pub file_path: String,
    pub line_number: u64,
    pub line_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchOptions {
    pub query: String,
    #[serde(default)]
    pub case_sensitive: bool,
    #[serde(default)]
    pub is_regex: bool,
    #[serde(default)]
    pub include_hidden: bool,
    #[serde(default = "default_max_matches")]
    pub max_matches: usize,
}

fn default_max_matches() -> usize {
    500
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PathStat {
    pub exists: bool,
    pub is_file: bool,
    pub is_dir: bool,
    pub size: u64,
}

pub fn path_stat(path: impl AsRef<Path>) -> PathStat {
    let p = path.as_ref();
    match fs::metadata(p) {
        Ok(meta) => PathStat {
            exists: true,
            is_file: meta.is_file(),
            is_dir: meta.is_dir(),
            size: meta.len(),
        },
        Err(_) => PathStat {
            exists: false,
            is_file: false,
            is_dir: false,
            size: 0,
        },
    }
}

pub fn create_entry(path: impl AsRef<Path>, is_dir: bool, initial_content: &str) -> CoreResult<()> {
    let p = path.as_ref();
    if is_dir {
        fs::create_dir_all(p)?;
    } else {
        if let Some(parent) = p.parent() {
            fs::create_dir_all(parent)?;
        }
        if !p.exists() {
            fs::write(p, initial_content.as_bytes())?;
        }
    }
    Ok(())
}

pub fn rename_entry(src: impl AsRef<Path>, dest: impl AsRef<Path>) -> CoreResult<()> {
    let s = src.as_ref();
    let d = dest.as_ref();
    if !s.exists() {
        return Err(CoreError::NotFound(s.display().to_string()));
    }
    if let Some(parent) = d.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::rename(s, d)?;
    Ok(())
}

pub fn delete_entry(path: impl AsRef<Path>) -> CoreResult<()> {
    let p = path.as_ref();
    if !p.exists() {
        return Ok(());
    }
    if p.is_dir() {
        fs::remove_dir_all(p)?;
    } else {
        fs::remove_file(p)?;
    }
    Ok(())
}

pub fn copy_entry(src: impl AsRef<Path>, dest: impl AsRef<Path>) -> CoreResult<()> {
    let s = src.as_ref();
    let d = dest.as_ref();
    if !s.exists() {
        return Err(CoreError::NotFound(s.display().to_string()));
    }
    if let Some(parent) = d.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::copy(s, d)?;
    Ok(())
}

pub fn read_dir_flat(dir: impl AsRef<Path>) -> CoreResult<Vec<String>> {
    let d = dir.as_ref();
    if !d.exists() || !d.is_dir() {
        return Err(CoreError::NotFound(d.display().to_string()));
    }
    let mut names = Vec::new();
    for entry in fs::read_dir(d)?.flatten() {
        names.push(entry.file_name().to_string_lossy().into_owned());
    }
    names.sort();
    Ok(names)
}

pub fn read_file_base64(path: impl AsRef<Path>) -> CoreResult<String> {
    let p = path.as_ref();
    if !p.exists() {
        return Err(CoreError::NotFound(p.display().to_string()));
    }
    let bytes = fs::read(p)?;
    Ok(BASE64.encode(bytes))
}

pub fn write_file_base64(path: impl AsRef<Path>, b64: &str) -> CoreResult<()> {
    let p = path.as_ref();
    let bytes = BASE64
        .decode(b64.trim())
        .map_err(|e| CoreError::InvalidInput(format!("Invalid base64 payload: {e}")))?;
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = p.with_extension("tmp.bin");
    fs::write(&tmp, bytes)?;
    fs::rename(&tmp, p)?;
    Ok(())
}

pub fn read_text_file(path: impl AsRef<Path>) -> CoreResult<String> {
    let p = path.as_ref();
    if !p.exists() {
        return Err(CoreError::NotFound(p.display().to_string()));
    }
    Ok(fs::read_to_string(p)?)
}

pub fn write_text_file_atomic(path: impl AsRef<Path>, content: &str) -> CoreResult<()> {
    let p = path.as_ref();
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = p.with_extension("tmp.write");
    fs::write(&tmp, content.as_bytes())?;
    fs::rename(&tmp, p)?;
    Ok(())
}

pub fn list_directory_tree(
    root: impl AsRef<Path>,
    max_depth: usize,
    include_hidden: bool,
) -> CoreResult<WorkspaceNode> {
    let root_path = root.as_ref();
    if !root_path.exists() {
        return Err(CoreError::NotFound(root_path.display().to_string()));
    }
    build_node(root_path, 0, max_depth, include_hidden)
}

fn build_node(
    path: &Path,
    depth: usize,
    max_depth: usize,
    include_hidden: bool,
) -> CoreResult<WorkspaceNode> {
    let name = path
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.display().to_string());
    let is_dir = path.is_dir();
    let extension = if is_dir {
        String::new()
    } else {
        path.extension()
            .map(|e| format!(".{}", e.to_string_lossy().to_lowercase()))
            .unwrap_or_default()
    };

    let mut children = Vec::new();
    if is_dir && depth < max_depth {
        let mut entries: Vec<_> = fs::read_dir(path)?.filter_map(Result::ok).collect();
        entries.sort_by(|a, b| {
            let ad = a.file_type().map(|t| t.is_dir()).unwrap_or(false);
            let bd = b.file_type().map(|t| t.is_dir()).unwrap_or(false);
            bd.cmp(&ad)
                .then_with(|| a.file_name().to_string_lossy().to_lowercase().cmp(&b.file_name().to_string_lossy().to_lowercase()))
        });
        for entry in entries {
            let fname = entry.file_name();
            let s = fname.to_string_lossy();
            if !include_hidden && s.starts_with('.') {
                continue;
            }
            if s == "node_modules" || s == "target" {
                continue;
            }
            children.push(build_node(&entry.path(), depth + 1, max_depth, include_hidden)?);
        }
    }

    Ok(WorkspaceNode {
        name,
        path: path.to_string_lossy().into_owned(),
        is_dir,
        extension,
        children,
    })
}

/// Fast in-process ripgrep search across `root` using `ignore` + `grep-searcher`.
pub fn search_workspace(root: impl AsRef<Path>, opts: &SearchOptions) -> CoreResult<Vec<SearchMatch>> {
    let root_path = root.as_ref();
    if !root_path.exists() {
        return Err(CoreError::NotFound(root_path.display().to_string()));
    }
    if opts.query.trim().is_empty() {
        return Ok(Vec::new());
    }

    let pattern = if opts.is_regex {
        opts.query.clone()
    } else {
        escape_regex(&opts.query)
    };

    let matcher = RegexMatcherBuilder::new()
        .case_insensitive(!opts.case_sensitive)
        .build(&pattern)
        .map_err(|e| CoreError::InvalidInput(format!("Invalid search pattern: {e}")))?;

    let mut searcher = SearcherBuilder::new().line_number(true).build();
    let walker = WalkBuilder::new(root_path)
        .hidden(!opts.include_hidden)
        .git_ignore(true)
        .build();

    let mut results = Vec::new();
    for entry in walker.flatten() {
        if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            continue;
        }
        let path_str = entry.path().to_string_lossy().into_owned();
        let _ = searcher.search_path(
            &matcher,
            entry.path(),
            UTF8(|line_num, line| {
                results.push(SearchMatch {
                    file_path: path_str.clone(),
                    line_number: line_num,
                    line_text: line.trim_end_matches(&['\r', '\n'][..]).to_string(),
                });
                Ok(results.len() < opts.max_matches)
            }),
        );
        if results.len() >= opts.max_matches {
            break;
        }
    }

    Ok(results)
}

fn escape_regex(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for ch in input.chars() {
        if "\\.+*?()|[]{}^$".contains(ch) {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn lists_tree_and_searches_with_ripgrep() {
        let dir = tempdir().unwrap();
        let note = dir.path().join("notes/hello.md");
        write_text_file_atomic(&note, "# Title\nMarkTextPro Rust Search Target\n").unwrap();
        write_text_file_atomic(dir.path().join(".hidden.md"), "MarkTextPro hidden\n").unwrap();

        let tree = list_directory_tree(dir.path(), 4, false).unwrap();
        assert_eq!(tree.children.len(), 1);
        assert_eq!(tree.children[0].name, "notes");

        let hits = search_workspace(
            dir.path(),
            &SearchOptions {
                query: "Search Target".into(),
                case_sensitive: false,
                is_regex: false,
                include_hidden: false,
                max_matches: 20,
            },
        )
        .unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].line_number, 2);
        assert!(hits[0].line_text.contains("MarkTextPro Rust Search Target"));

        // CRUD & binary base64 ops
        let bin = dir.path().join("bin/data.bin");
        write_file_base64(&bin, "bWFya3RleHRwcm8=").unwrap();
        assert_eq!(read_file_base64(&bin).unwrap(), "bWFya3RleHRwcm8=");
        let moved = dir.path().join("bin/moved.bin");
        rename_entry(&bin, &moved).unwrap();
        assert!(path_stat(&moved).is_file);
        delete_entry(&moved).unwrap();
        assert!(!path_stat(&moved).exists);
    }
}
