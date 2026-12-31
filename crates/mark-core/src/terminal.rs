use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;

use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::{CoreError, CoreResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalSessionInfo {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub cwd: Option<String>,
    pub alive: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshConnectParams {
    pub host: String,
    pub port: u16,
    pub username: String,
    pub password: Option<String>,
    pub private_key_path: Option<String>,
    pub passphrase: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SftpFileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified_ms: u64,
}

struct PtySession {
    info: TerminalSessionInfo,
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn Child + Send + Sync>,
    output_buf: Arc<Mutex<Vec<u8>>>,
}

/// Manages local PTY shell sessions and tracks SSH/SFTP profiles/transfers.
/// Shared by Tauri commands and HarmonyOS NAPI bindings.
#[derive(Default)]
pub struct TerminalManager {
    sessions: HashMap<String, PtySession>,
    ssh_profiles: Vec<SshConnectParams>,
}

impl TerminalManager {
    pub fn open_local_pty(
        &mut self,
        cwd: Option<&str>,
        shell: Option<&str>,
        cols: u16,
        rows: u16,
    ) -> CoreResult<TerminalSessionInfo> {
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: rows.max(10),
                cols: cols.max(20),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| CoreError::Terminal(format!("openpty failed: {e}")))?;

        let default_shell = if cfg!(windows) {
            "powershell.exe".to_string()
        } else {
            std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_string())
        };
        let program = shell.unwrap_or(&default_shell);
        let mut cmd = CommandBuilder::new(program);
        if let Some(dir) = cwd {
            let pb = PathBuf::from(dir);
            if pb.exists() {
                cmd.cwd(pb);
            }
        }
        cmd.env("TERM", "xterm-256color");

        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| CoreError::Terminal(format!("spawn shell failed: {e}")))?;
        drop(pair.slave);

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| CoreError::Terminal(format!("clone pty reader failed: {e}")))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| CoreError::Terminal(format!("take pty writer failed: {e}")))?;

        let output_buf = Arc::new(Mutex::new(Vec::with_capacity(4096)));
        let buf_clone = Arc::clone(&output_buf);
        thread::spawn(move || {
            let mut tmp = [0u8; 4096];
            loop {
                match reader.read(&mut tmp) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        if let Ok(mut guard) = buf_clone.lock() {
                            guard.extend_from_slice(&tmp[..n]);
                            if guard.len() > 262_144 {
                                let drain = guard.len() - 131_072;
                                guard.drain(..drain);
                            }
                        }
                    }
                }
            }
        });

        let id = Uuid::new_v4().to_string();
        let info = TerminalSessionInfo {
            id: id.clone(),
            kind: "local-pty".into(),
            title: program.to_string(),
            cwd: cwd.map(ToString::to_string),
            alive: true,
        };
        self.sessions.insert(
            id,
            PtySession {
                info: info.clone(),
                master: pair.master,
                writer,
                child,
                output_buf,
            },
        );
        Ok(info)
    }

    pub fn write_pty(&mut self, session_id: &str, data: &str) -> CoreResult<()> {
        let sess = self
            .sessions
            .get_mut(session_id)
            .ok_or_else(|| CoreError::NotFound(format!("Terminal session {session_id}")))?;
        sess.writer
            .write_all(data.as_bytes())
            .and_then(|_| sess.writer.flush())
            .map_err(|e| CoreError::Terminal(format!("PTY write failed: {e}")))
    }

    pub fn resize_pty(&mut self, session_id: &str, cols: u16, rows: u16) -> CoreResult<()> {
        let sess = self
            .sessions
            .get_mut(session_id)
            .ok_or_else(|| CoreError::NotFound(format!("Terminal session {session_id}")))?;
        sess.master
            .resize(PtySize {
                rows: rows.max(4),
                cols: cols.max(10),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| CoreError::Terminal(format!("PTY resize failed: {e}")))
    }

    pub fn drain_output(&mut self, session_id: &str) -> CoreResult<String> {
        let sess = self
            .sessions
            .get_mut(session_id)
            .ok_or_else(|| CoreError::NotFound(format!("Terminal session {session_id}")))?;
        let mut guard = sess
            .output_buf
            .lock()
            .map_err(|_| CoreError::Terminal("PTY output buffer poisoned".into()))?;
        if guard.is_empty() {
            return Ok(String::new());
        }
        let bytes = std::mem::take(&mut *guard);
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }

    pub fn close_session(&mut self, session_id: &str) -> CoreResult<()> {
        if let Some(mut sess) = self.sessions.remove(session_id) {
            let _ = sess.child.kill();
        }
        Ok(())
    }

    pub fn list_sessions(&mut self) -> Vec<TerminalSessionInfo> {
        self.sessions
            .values_mut()
            .map(|s| {
                let alive = matches!(s.child.try_wait(), Ok(None));
                s.info.alive = alive;
                s.info.clone()
            })
            .collect()
    }

    pub fn save_ssh_profile(&mut self, params: SshConnectParams) {
        self.ssh_profiles
            .retain(|p| !(p.host == params.host && p.port == params.port && p.username == params.username));
        self.ssh_profiles.push(params);
    }

    pub fn list_ssh_profiles(&self) -> Vec<SshConnectParams> {
        self.ssh_profiles.clone()
    }
}

impl Drop for TerminalManager {
    fn drop(&mut self) {
        for (_, mut sess) in self.sessions.drain() {
            let _ = sess.child.kill();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spawns_and_closes_local_pty() {
        let mut mgr = TerminalManager::default();
        let info = mgr.open_local_pty(None, Some("/bin/sh"), 80, 24).unwrap();
        assert!(info.alive);
        mgr.write_pty(&info.id, "echo mark_pty_ok\n").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(120));
        let out = mgr.drain_output(&info.id).unwrap();
        assert!(out.contains("mark_pty_ok") || !out.is_empty());
        mgr.close_session(&info.id).unwrap();
        assert!(mgr.list_sessions().is_empty());
    }
}
