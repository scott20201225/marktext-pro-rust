use std::time::{SystemTime, UNIX_EPOCH};

use arboard::Clipboard;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::{CoreError, CoreResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardEntry {
    pub id: String,
    pub kind: String,
    pub text: String,
    pub created_at_ms: u64,
    pub expires_at_ms: Option<u64>,
    pub pinned: bool,
}

pub struct ClipboardService {
    entries: Vec<ClipboardEntry>,
    max_items: usize,
}

impl Default for ClipboardService {
    fn default() -> Self {
        Self {
            entries: Vec::new(),
            max_items: 200,
        }
    }
}

impl ClipboardService {
    pub fn write_os_text(&self, text: &str) -> CoreResult<()> {
        let mut cb = Clipboard::new().map_err(|e| CoreError::Clipboard(e.to_string()))?;
        cb.set_text(text.to_string())
            .map_err(|e| CoreError::Clipboard(e.to_string()))
    }

    pub fn read_os_text(&self) -> CoreResult<String> {
        let mut cb = Clipboard::new().map_err(|e| CoreError::Clipboard(e.to_string()))?;
        cb.get_text().map_err(|e| CoreError::Clipboard(e.to_string()))
    }

    pub fn record_text(&mut self, text: &str, expire_minutes: Option<u32>) -> ClipboardEntry {
        self.prune_expired();
        let now = now_ms();
        let expires_at_ms = expire_minutes
            .filter(|&m| m > 0)
            .map(|m| now + (m as u64) * 60_000);

        self.entries.retain(|e| e.text != text);
        let item = ClipboardEntry {
            id: Uuid::new_v4().to_string(),
            kind: "text".into(),
            text: text.to_string(),
            created_at_ms: now,
            expires_at_ms,
            pinned: false,
        };
        self.entries.insert(0, item.clone());
        if self.entries.len() > self.max_items {
            self.entries.truncate(self.max_items);
        }
        item
    }

    pub fn list(&mut self) -> Vec<ClipboardEntry> {
        self.prune_expired();
        self.entries.clone()
    }

    pub fn toggle_pin(&mut self, id: &str) -> Option<ClipboardEntry> {
        if let Some(entry) = self.entries.iter_mut().find(|e| e.id == id) {
            entry.pinned = !entry.pinned;
            return Some(entry.clone());
        }
        None
    }

    pub fn delete_entry(&mut self, id: &str) -> bool {
        let before = self.entries.len();
        self.entries.retain(|e| e.id != id);
        self.entries.len() < before
    }

    pub fn clear_all(&mut self) {
        self.entries.clear();
    }

    pub fn prune_expired(&mut self) {
        let now = now_ms();
        self.entries
            .retain(|item| item.pinned || item.expires_at_ms.map(|exp| now < exp).unwrap_or(true));
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prunes_expired_clipboard_entries_unless_pinned() {
        let mut svc = ClipboardService::default();
        svc.entries.push(ClipboardEntry {
            id: "1".into(),
            kind: "text".into(),
            text: "old secret".into(),
            created_at_ms: 1,
            expires_at_ms: Some(10),
            pinned: false,
        });
        svc.entries.push(ClipboardEntry {
            id: "2".into(),
            kind: "text".into(),
            text: "pinned secret".into(),
            created_at_ms: 1,
            expires_at_ms: Some(10),
            pinned: true,
        });

        let active = svc.list();
        assert_eq!(active.len(), 1);
        assert_eq!(active[0].id, "2");
    }

    #[test]
    fn toggle_pin_and_delete_clipboard_entry() {
        let mut svc = ClipboardService::default();
        let entry = svc.record_text("hello", None);
        assert!(!entry.pinned);

        let toggled = svc.toggle_pin(&entry.id).unwrap();
        assert!(toggled.pinned);
        assert!(svc.delete_entry(&entry.id));
        assert!(svc.list().is_empty());
    }
}
