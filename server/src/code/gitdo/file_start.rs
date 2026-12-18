// A file of the folder read without holding up the server: its start only, or all of it up to a size (blame, message,
// review and own look at new files and line ends this way).
use std::path::Path;
use tokio::io::AsyncReadExt;

/// At most `max` bytes from the start of a file, and its whole size; None when it isn't a file (a folder, gone).
pub async fn file_start(full: &Path, max: u64) -> Option<(Vec<u8>, u64)> {
    let f = tokio::fs::File::open(full).await.ok()?;
    let st = f.metadata().await.ok()?;
    if !st.is_file() {
        return None;
    }
    let mut buf = Vec::with_capacity(st.len().min(max) as usize);
    f.take(st.len().min(max)).read_to_end(&mut buf).await.ok()?;
    Some((buf, st.len()))
}
