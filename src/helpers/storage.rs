//! Saving a user's data file. The browser's /overwrite and the AI service both
//! save through `commit`, which holds a lock per file, and so a save can't land
//! between another writer's mtime check and its write.

use axum::http::StatusCode;
use std::collections::HashMap;
use std::sync::{Arc, OnceLock};
use tokio::sync::Mutex;

static LOCKS: OnceLock<std::sync::Mutex<HashMap<String, Arc<Mutex<()>>>>> = OnceLock::new();

fn lock_for(path: &str) -> Arc<Mutex<()>> {
    let mut locks = LOCKS.get_or_init(Default::default).lock().unwrap();
    locks.entry(path.to_string()).or_default().clone()
}

/// The file's modification time in ms, as /mtime reports it.
pub fn mtime(path: &str) -> Option<String> {
    std::fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .map(|modified| crate::commons::systime_ms(modified).to_string())
        .ok()
}

/// Replaces `path` with the finished file at `tmp_path`, after keeping the
/// previous version as .swp. When `base` is given and the file has changed
/// since that mtime, nothing is written and the current mtime is returned as
/// the error. On success the new mtime is returned.
pub async fn commit(path: &str, tmp_path: &str, base: Option<&str>) -> Result<Result<String, String>, StatusCode> {
    let err = StatusCode::INTERNAL_SERVER_ERROR;
    let lock = lock_for(path);
    let _guard = lock.lock().await;

    let current = mtime(path);
    if let (Some(base), Some(current)) = (base, &current) {
        if base != current {
            let _ = tokio::fs::remove_file(tmp_path).await;
            return Ok(Err(current.clone()));
        }
    }

    if current.is_some() {
        tokio::fs::copy(path, format!("{path}.swp")).await.map_err(|_| err)?;
    }
    // a rename replaces the file in one step, and so readers never see half of it
    tokio::fs::rename(tmp_path, path).await.map_err(|_| err)?;

    Ok(Ok(mtime(path).unwrap_or_default()))
}
