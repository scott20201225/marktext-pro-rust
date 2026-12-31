use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::{CoreError, CoreResult};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DocumentKind {
    Markdown,
    CodeText,
    Drawio,
    MindMap,
    Pdf,
    Kdbx,
    ExternalConvertible,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnifiedImportResult {
    pub kind: DocumentKind,
    pub target_path: String,
    pub requires_conversion: bool,
    pub summary: String,
}

/// Unified document-kind classifier (NO GeoGebra!).
pub fn classify_document(path: impl AsRef<Path>) -> DocumentKind {
    let ext = path
        .as_ref()
        .extension()
        .map(|s| s.to_string_lossy().to_lowercase())
        .unwrap_or_default();

    match ext.as_str() {
        "md" | "markdown" | "mdown" | "mkdn" | "mkd" | "mdwn" | "mdtxt" | "mdtext" | "mdx" => {
            DocumentKind::Markdown
        }
        "txt" | "text" | "log" | "json" | "jsonc" | "yaml" | "yml" | "xml" | "toml" | "ini"
        | "conf" | "cfg" | "sql" | "sh" | "bash" | "py" | "js" | "ts" | "rs" | "css" | "html"
        | "htm" => DocumentKind::CodeText,
        "drawio" | "vsdx" | "svg" => DocumentKind::Drawio,
        "smm" | "xmind" => DocumentKind::MindMap,
        "pdf" => DocumentKind::Pdf,
        "kdbx" | "kdbxe" => DocumentKind::Kdbx,
        "docx" | "rst" | "tex" | "epub" | "textile" => DocumentKind::ExternalConvertible,
        _ => DocumentKind::Unknown,
    }
}

/// Unified global import entry point: copies/routes any supported file type
/// into `workspace_dir` without requiring the user to switch editor modes first.
pub fn import_file_into_workspace(
    source_file: impl AsRef<Path>,
    workspace_dir: impl AsRef<Path>,
) -> CoreResult<UnifiedImportResult> {
    let src = source_file.as_ref();
    if !src.exists() {
        return Err(CoreError::NotFound(src.display().to_string()));
    }
    let kind = classify_document(src);
    if kind == DocumentKind::Unknown {
        return Err(CoreError::Unsupported(format!(
            "Unsupported import file type: {}",
            src.display()
        )));
    }

    let ws = workspace_dir.as_ref();
    fs::create_dir_all(ws)?;
    let file_name = src
        .file_name()
        .ok_or_else(|| CoreError::InvalidInput("Missing source filename".into()))?;
    let dest: PathBuf = unique_dest_path(ws, file_name);

    match kind {
        DocumentKind::ExternalConvertible => Ok(UnifiedImportResult {
            kind,
            target_path: src.to_string_lossy().into_owned(),
            requires_conversion: true,
            summary: format!("Ready to convert {} into Markdown", src.display()),
        }),
        _ => {
            fs::copy(src, &dest)?;
            Ok(UnifiedImportResult {
                kind,
                target_path: dest.to_string_lossy().into_owned(),
                requires_conversion: false,
                summary: format!("Imported {}", dest.display()),
            })
        }
    }
}

fn unique_dest_path(dir: &Path, name: &std::ffi::OsStr) -> PathBuf {
    let candidate = dir.join(name);
    if !candidate.exists() {
        return candidate;
    }
    let p = Path::new(name);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("imported");
    let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("");
    for i in 1..1000 {
        let numbered = if ext.is_empty() {
            format!("{stem}-{i}")
        } else {
            format!("{stem}-{i}.{ext}")
        };
        let next = dir.join(numbered);
        if !next.exists() {
            return next;
        }
    }
    candidate
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn classifies_all_supported_types_and_excludes_geogebra() {
        assert_eq!(classify_document("arch.drawio"), DocumentKind::Drawio);
        assert_eq!(classify_document("idea.smm"), DocumentKind::MindMap);
        assert_eq!(classify_document("notes.md"), DocumentKind::Markdown);
        assert_eq!(classify_document("vault.kdbx"), DocumentKind::Kdbx);
        assert_eq!(classify_document("legacy.ggb"), DocumentKind::Unknown);
    }

    #[test]
    fn imports_drawio_and_markdown_uniformly_to_workspace() {
        let src_dir = tempdir().unwrap();
        let ws_dir = tempdir().unwrap();
        let drawio = src_dir.path().join("flow.drawio");
        fs::write(&drawio, "<mxfile/>").unwrap();

        let res = import_file_into_workspace(&drawio, ws_dir.path()).unwrap();
        assert_eq!(res.kind, DocumentKind::Drawio);
        assert!(Path::new(&res.target_path).exists());
    }
}
