use thiserror::Error;

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("Invalid input: {0}")]
    InvalidInput(String),

    #[error("Path not found: {0}")]
    NotFound(String),

    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),

    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),

    #[error("Git error: {0}")]
    Git(String),

    #[error("Vault/KDBX error: {0}")]
    Vault(String),

    #[error("Terminal/SSH error: {0}")]
    Terminal(String),

    #[error("Clipboard error: {0}")]
    Clipboard(String),

    #[error("Unsupported capability: {0}")]
    Unsupported(String),
}

pub type CoreResult<T> = Result<T, CoreError>;
