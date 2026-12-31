use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use axum::extract::State;
use axum::response::Json;
use axum::routing::get;
use axum::Router;
use serde::{Deserialize, Serialize};
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use tower_http::cors::CorsLayer;
use tower_http::services::ServeDir;

use crate::error::{CoreError, CoreResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanShareStatus {
    pub running: bool,
    pub port: Option<u16>,
    pub url: Option<String>,
    pub root_dir: Option<String>,
}

#[derive(Clone)]
struct ShareAppState {
    root_dir: PathBuf,
}

/// Manages an embedded lightweight Axum HTTP server for local LAN / MarkShare
/// document & file transfer without spawning external Node HTTP processes.
#[derive(Default)]
pub struct LanShareManager {
    shutdown_tx: Option<oneshot::Sender<()>>,
    status: LanShareStatus,
}

impl Default for LanShareStatus {
    fn default() -> Self {
        Self {
            running: false,
            port: None,
            url: None,
            root_dir: None,
        }
    }
}

impl LanShareManager {
    pub fn status(&self) -> LanShareStatus {
        self.status.clone()
    }

    pub async fn start(
        &mut self,
        root_dir: impl AsRef<Path>,
        preferred_port: Option<u16>,
    ) -> CoreResult<LanShareStatus> {
        self.stop();
        let dir = root_dir.as_ref().to_path_buf();
        if !dir.exists() || !dir.is_dir() {
            return Err(CoreError::NotFound(dir.display().to_string()));
        }

        let port = preferred_port.unwrap_or(0);
        let addr: SocketAddr = ([0, 0, 0, 0], port).into();
        let listener = TcpListener::bind(addr)
            .await
            .map_err(|e| CoreError::Io(e))?;
        let local_port = listener.local_addr()?.port();

        let state = Arc::new(ShareAppState {
            root_dir: dir.clone(),
        });
        let router = Router::new()
            .route("/api/health", get(health_handler))
            .with_state(state)
            .fallback_service(ServeDir::new(&dir))
            .layer(CorsLayer::permissive());

        let (tx, rx) = oneshot::channel::<()>();
        tokio::spawn(async move {
            let server = axum::serve(listener, router).with_graceful_shutdown(async {
                let _ = rx.await;
            });
            let _ = server.await;
        });

        let url = format!("http://127.0.0.1:{local_port}");
        let status = LanShareStatus {
            running: true,
            port: Some(local_port),
            url: Some(url),
            root_dir: Some(dir.to_string_lossy().into_owned()),
        };
        self.shutdown_tx = Some(tx);
        self.status = status.clone();
        Ok(status)
    }

    pub fn stop(&mut self) -> LanShareStatus {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
        self.status = LanShareStatus::default();
        self.status.clone()
    }
}

async fn health_handler(State(state): State<Arc<ShareAppState>>) -> Json<serde_json::Value> {
    Json(serde_json::json!({
        "ok": true,
        "root": state.root_dir.to_string_lossy()
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[tokio::test]
    async fn starts_and_stops_lan_share_server() {
        let dir = tempdir().unwrap();
        let mut mgr = LanShareManager::default();
        let st = mgr.start(dir.path(), Some(0)).await.unwrap();
        assert!(st.running);
        assert!(st.port.unwrap() > 0);
        let stopped = mgr.stop();
        assert!(!stopped.running);
    }
}
