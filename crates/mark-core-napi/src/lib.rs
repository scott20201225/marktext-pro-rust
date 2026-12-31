use std::path::PathBuf;
use std::sync::OnceLock;

use mark_core::CoreBridge;
use napi_derive_ohos::napi;
use napi_ohos::{Error, Result, Status};
use serde_json::Value;

static BRIDGE: OnceLock<CoreBridge> = OnceLock::new();
static RUNTIME: OnceLock<tokio::runtime::Runtime> = OnceLock::new();

fn runtime() -> Result<&'static tokio::runtime::Runtime> {
    if let Some(rt) = RUNTIME.get() {
        return Ok(rt);
    }
    let rt = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .map_err(|e| Error::new(Status::GenericFailure, format!("tokio runtime init failed: {e}")))?;
    let _ = RUNTIME.set(rt);
    Ok(RUNTIME.get().expect("runtime initialized"))
}

fn bridge() -> Result<&'static CoreBridge> {
    if let Some(b) = BRIDGE.get() {
        return Ok(b);
    }
    let b = CoreBridge::new(None)
        .map_err(|e| Error::new(Status::GenericFailure, format!("CoreBridge init failed: {e}")))?;
    let _ = BRIDGE.set(b);
    Ok(BRIDGE.get().expect("bridge initialized"))
}

#[napi]
pub fn init_core(config_dir: Option<String>) -> Result<String> {
    if let Some(b) = BRIDGE.get() {
        let dir = b
            .state
            .config
            .lock()
            .map(|c| c.path().display().to_string())
            .unwrap_or_default();
        return Ok(dir);
    }
    let path_buf = config_dir.map(PathBuf::from);
    let b = CoreBridge::new(path_buf.as_deref())
        .map_err(|e| Error::new(Status::GenericFailure, e.to_string()))?;
    let _ = BRIDGE.set(b);
    Ok(serde_json::json!({ "ok": true }).to_string())
}

#[napi]
pub fn dispatch_json(method: String, params_json: String) -> Result<String> {
    let params: Value = if params_json.trim().is_empty() {
        Value::Null
    } else {
        serde_json::from_str(&params_json)
            .map_err(|e| Error::new(Status::InvalidArg, format!("Invalid JSON params: {e}")))?
    };

    let b = bridge()?;
    let result = runtime()?
        .block_on(b.dispatch_async(&method, params))
        .map_err(|e| Error::new(Status::GenericFailure, e.to_string()))?;

    serde_json::to_string(&result)
        .map_err(|e| Error::new(Status::GenericFailure, format!("Serialize failed: {e}")))
}
