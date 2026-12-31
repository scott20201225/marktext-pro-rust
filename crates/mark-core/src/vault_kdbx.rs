use std::collections::HashMap;
use std::fs::{self, File};
use std::path::{Path, PathBuf};

use keepass::db::{fields, EntryRef, GroupRef};
use keepass::{Database, DatabaseKey};
use serde::{Deserialize, Serialize};
use totp_rs::{Builder, Secret, Totp};
use zeroize::Zeroizing;

use crate::error::{CoreError, CoreResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KdbxGroupSummary {
    pub uuid: String,
    pub name: String,
    pub parent_uuid: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KdbxEntrySummary {
    pub uuid: String,
    pub group_uuid: String,
    pub title: String,
    pub username: String,
    pub url: String,
    pub has_totp: bool,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KdbxEntryDetail {
    pub uuid: String,
    pub group_uuid: String,
    pub title: String,
    pub username: String,
    pub password: String,
    pub url: String,
    pub notes: String,
    pub totp_code: Option<String>,
    pub totp_remaining_seconds: Option<u64>,
    pub custom_fields: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KdbxVaultSnapshot {
    pub file_path: String,
    pub root_name: String,
    pub groups: Vec<KdbxGroupSummary>,
    pub entries: Vec<KdbxEntrySummary>,
}

struct UnlockedVault {
    db: Database,
    key: DatabaseKey,
    path: PathBuf,
}

#[derive(Default)]
pub struct KdbxVaultManager {
    open_vaults: HashMap<String, UnlockedVault>,
}

impl KdbxVaultManager {
    pub fn open_or_unlock(
        &mut self,
        file_path: impl AsRef<Path>,
        password: &str,
        keyfile_path: Option<&Path>,
    ) -> CoreResult<KdbxVaultSnapshot> {
        let abs = file_path.as_ref().to_path_buf();
        if !abs.exists() {
            return Err(CoreError::NotFound(abs.display().to_string()));
        }
        let mut key = DatabaseKey::new().with_password(password);
        if let Some(kf) = keyfile_path {
            let mut f = File::open(kf)?;
            key = key
                .with_keyfile(&mut f)
                .map_err(|e| CoreError::Vault(format!("Invalid KDBX keyfile: {e}")))?;
        }
        let mut file = File::open(&abs)?;
        let db = Database::open(&mut file, key.clone())
            .map_err(|e| CoreError::Vault(format!("Failed to unlock KDBX: {e}")))?;

        let key_str = abs.to_string_lossy().into_owned();
        let snap = build_snapshot(&key_str, &db);
        self.open_vaults.insert(
            key_str,
            UnlockedVault {
                db,
                key,
                path: abs,
            },
        );
        Ok(snap)
    }

    pub fn create_vault(
        &mut self,
        file_path: impl AsRef<Path>,
        password: &str,
        vault_name: &str,
    ) -> CoreResult<KdbxVaultSnapshot> {
        let abs = file_path.as_ref().to_path_buf();
        if let Some(parent) = abs.parent() {
            fs::create_dir_all(parent)?;
        }
        let mut db = Database::new();
        db.meta.database_name = Some(vault_name.to_string());
        db.root_mut().name = vault_name.to_string();
        let key = DatabaseKey::new().with_password(password);

        let tmp = abs.with_extension("kdbx.tmp");
        {
            let mut out = File::create(&tmp)?;
            db.save(&mut out, key.clone())
                .map_err(|e| CoreError::Vault(format!("Save KDBX failed: {e}")))?;
        }
        fs::rename(&tmp, &abs)?;
        let key_str = abs.to_string_lossy().into_owned();
        let snap = build_snapshot(&key_str, &db);
        self.open_vaults.insert(
            key_str,
            UnlockedVault {
                db,
                key,
                path: abs,
            },
        );
        Ok(snap)
    }

    pub fn lock(&mut self, file_path: &str) {
        self.open_vaults.remove(file_path);
    }

    pub fn lock_all(&mut self) {
        self.open_vaults.clear();
    }

    pub fn get_entry(&self, file_path: &str, entry_uuid: &str) -> CoreResult<KdbxEntryDetail> {
        let vault = self
            .open_vaults
            .get(file_path)
            .ok_or_else(|| CoreError::Vault("Vault is locked".into()))?;
        let root_id = vault.db.root().id();
        let (group_uuid, entry_id) = find_entry_id(&vault.db, root_id, entry_uuid)
            .ok_or_else(|| CoreError::NotFound(format!("Entry {entry_uuid}")))?;
        let entry = vault
            .db
            .entry(entry_id)
            .ok_or_else(|| CoreError::NotFound(format!("Entry {entry_uuid}")))?;

        let otp_raw = entry.get(fields::OTP).or_else(|| entry.get("TOTP"));
        let (totp_code, totp_remaining_seconds) = otp_raw
            .and_then(|uri| compute_totp(uri).ok())
            .map(|(code, rem)| (Some(code), Some(rem)))
            .unwrap_or((None, None));

        let mut custom_fields = HashMap::new();
        for (k, v) in &entry.fields {
            if matches!(
                k.as_str(),
                fields::TITLE | fields::USERNAME | fields::PASSWORD | fields::URL | fields::NOTES
            ) {
                continue;
            }
            custom_fields.insert(k.clone(), v.get().clone());
        }

        let password = Zeroizing::new(entry.get_password().unwrap_or_default().to_string());
        Ok(KdbxEntryDetail {
            uuid: entry.id().uuid().to_string(),
            group_uuid,
            title: entry.get_title().unwrap_or_default().to_string(),
            username: entry.get_username().unwrap_or_default().to_string(),
            password: password.to_string(),
            url: entry.get_url().unwrap_or_default().to_string(),
            notes: entry.get(fields::NOTES).unwrap_or_default().to_string(),
            totp_code,
            totp_remaining_seconds,
            custom_fields,
        })
    }

    pub fn add_entry(
        &mut self,
        file_path: &str,
        title: &str,
        username: &str,
        password: &str,
        url: &str,
        notes: &str,
    ) -> CoreResult<KdbxEntrySummary> {
        let vault = self
            .open_vaults
            .get_mut(file_path)
            .ok_or_else(|| CoreError::Vault("Vault is locked".into()))?;
        let root_uuid = vault.db.root().id().uuid().to_string();

        let summary = {
            let mut root = vault.db.root_mut();
            let mut entry = root.add_entry();
            entry.edit(|e| {
                e.set_unprotected(fields::TITLE, title);
                e.set_unprotected(fields::USERNAME, username);
                e.set_protected(fields::PASSWORD, password);
                if !url.is_empty() {
                    e.set_unprotected(fields::URL, url);
                }
                if !notes.is_empty() {
                    e.set_unprotected(fields::NOTES, notes);
                }
            });
            entry_to_summary(&root_uuid, &entry.as_ref())
        };

        let tmp = vault.path.with_extension("kdbx.tmp");
        {
            let mut out = File::create(&tmp)?;
            vault
                .db
                .save(&mut out, vault.key.clone())
                .map_err(|e| CoreError::Vault(format!("Save KDBX failed: {e}")))?;
        }
        fs::rename(&tmp, &vault.path)?;
        Ok(summary)
    }
}

fn build_snapshot(file_path: &str, db: &Database) -> KdbxVaultSnapshot {
    let mut groups = Vec::new();
    let mut entries = Vec::new();
    let root = db.root();
    collect_group(&root, None, &mut groups, &mut entries);
    KdbxVaultSnapshot {
        file_path: file_path.to_string(),
        root_name: db
            .meta
            .database_name
            .clone()
            .unwrap_or_else(|| root.name.clone()),
        groups,
        entries,
    }
}

fn collect_group(
    group: &GroupRef<'_>,
    parent_uuid: Option<String>,
    groups: &mut Vec<KdbxGroupSummary>,
    entries: &mut Vec<KdbxEntrySummary>,
) {
    let g_uuid = group.id().uuid().to_string();
    groups.push(KdbxGroupSummary {
        uuid: g_uuid.clone(),
        name: group.name.clone(),
        parent_uuid,
    });
    for entry in group.entries() {
        entries.push(entry_to_summary(&g_uuid, &entry));
    }
    for sub in group.groups() {
        collect_group(&sub, Some(g_uuid.clone()), groups, entries);
    }
}

fn entry_to_summary(group_uuid: &str, entry: &EntryRef<'_>) -> KdbxEntrySummary {
    let has_totp = entry.get(fields::OTP).is_some() || entry.get("TOTP").is_some();
    KdbxEntrySummary {
        uuid: entry.id().uuid().to_string(),
        group_uuid: group_uuid.to_string(),
        title: entry.get_title().unwrap_or_default().to_string(),
        username: entry.get_username().unwrap_or_default().to_string(),
        url: entry.get_url().unwrap_or_default().to_string(),
        has_totp,
        tags: entry.tags.clone(),
    }
}

fn find_entry_id(
    db: &Database,
    group_id: keepass::db::GroupId,
    uuid: &str,
) -> Option<(String, keepass::db::EntryId)> {
    let group = db.group(group_id)?;
    let g_uuid = group.id().uuid().to_string();
    if let Some(entry) = group.entries().find(|e| e.id().uuid().to_string() == uuid) {
        return Some((g_uuid, entry.id()));
    }
    for sub in group.groups() {
        if let Some(found) = find_entry_id(db, sub.id(), uuid) {
            return Some(found);
        }
    }
    None
}

pub fn compute_totp(otp_input: &str) -> CoreResult<(String, u64)> {
    let totp: Totp = if otp_input.trim_start().starts_with("otpauth://") {
        Totp::from_url(otp_input.trim())
            .map_err(|e| CoreError::Vault(format!("Invalid otpauth URI: {e}")))?
    } else {
        let secret = Secret::try_from_base32(otp_input.trim())
            .map_err(|e| CoreError::Vault(format!("Invalid TOTP secret: {e}")))?;
        Builder::new().with_secret(secret).build_noncompliant()
    };

    let remaining = totp.ttl();
    let code = totp.generate_current().to_string();
    Ok((code, remaining))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn creates_unlocks_and_reads_kdbx4_entry_with_totp() {
        let dir = tempdir().unwrap();
        let db_path = dir.path().join("vault.kdbx");
        let mut mgr = KdbxVaultManager::default();

        let snap = mgr.create_vault(&db_path, "MasterPass#2026", "Work").unwrap();
        assert_eq!(snap.root_name, "Work");

        let path_str = db_path.to_string_lossy().into_owned();
        let entry = mgr
            .add_entry(
                &path_str,
                "GitHub",
                "scott",
                "s3cr3t!",
                "https://github.com",
                "2FA enabled",
            )
            .unwrap();
        assert_eq!(entry.title, "GitHub");

        mgr.lock(&path_str);
        assert!(mgr.get_entry(&path_str, &entry.uuid).is_err());

        mgr.open_or_unlock(&db_path, "MasterPass#2026", None).unwrap();
        let detail = mgr.get_entry(&path_str, &entry.uuid).unwrap();
        assert_eq!(detail.password, "s3cr3t!");

        let (code, rem) = compute_totp("JBSWY3DPEHPK3PXP").unwrap();
        assert_eq!(code.len(), 6);
        assert!((1..=30).contains(&rem));
    }
}
