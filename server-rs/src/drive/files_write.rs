// What Drive writes besides moving things around (files.rs): a text saved, an upload streamed to the disk, and a
// file shown in the computer's own file manager.
use super::files::join;
use super::safe::{resolve, resolve_dir, segments_of, try_unique_name};
use crate::base::*;
use futures_util::StreamExt;
use std::path::Path;
use tokio::io::AsyncWriteExt;

fn plain(why: String) -> Fail {
    Fail::kind("PathError", why)
}
fn base_name(p: &Path) -> String {
    p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

/// Hand the path to the computer's own file manager: Windows' Explorer, else xdg-open. A file is pointed at (selected
/// in its folder), a folder is opened.
pub async fn reveal(file: &str) {
    // (Gone: what was there is opened anyway.)
    let is_dir = std::fs::metadata(file).is_ok_and(|m| m.is_dir());
    let o = proc::Opts { timeout: 30_000, ..Default::default() };
    if cfg!(windows) {
        let mut c = proc::cmd("explorer.exe");
        #[cfg(windows)]
        if is_dir {
            c.arg(file);
        } else {
            // (Explorer reads its own command line: "/select," and the path as one argument, quoted.)
            c.raw_arg(format!("\"/select,{file}\""));
        }
        let _ = proc::finish(c, o).await;
    } else {
        let _ = proc::run("xdg-open", &[file], o).await;
    }
}

/// Write text into a file of the folder `rel`. With `create`: a new file under `name` (a taken name gets " (2)", as an
/// upload does). Without: the file `name` must already be there, and its text is replaced. A bad name or a path out
/// is refused before anything is written.
pub async fn write_text(root: &str, rel: &str, name: &str, content: &str, create: bool) -> Res<String> {
    let dir = resolve_dir(root, rel)?;
    let clean = name.trim();
    if segments_of(clean)?.len() != 1 {
        return Err(plain("That isn't a plain file name.".into()));
    }
    if js::len(content) > 20 * 1024 * 1024 {
        return Err(plain("That text is too large.".into()));
    }
    if create {
        let target = Path::new(&dir).join(try_unique_name(&dir, clean)?);
        tokio::fs::write(&target, content).await?;
        return Ok(base_name(&target));
    }
    let target = resolve(root, &join(rel, clean))?;
    if !std::fs::metadata(&target).is_ok_and(|m| m.is_file()) {
        return Err(plain(format!("\"{clean}\" isn't there.")));
    }
    tokio::fs::write(&target, content).await?;
    Ok(base_name(Path::new(&target)))
}

/// Write an upload into `rel` under `name`, streamed (large files go straight to the disk). A name already taken gets
/// " (2)". A bad name or a path out is refused before anything is written. Answers its name and size.
pub async fn save_upload(root: &str, rel: &str, name: &str, req: &Req) -> Res<(String, u64)> {
    let dir = resolve_dir(root, rel)?;
    let clean = match name.trim() {
        "" => "upload",
        n => n,
    };
    if segments_of(clean)?.len() != 1 {
        return Err(plain("That isn't a plain file name.".into()));
    }
    let target = Path::new(&dir).join(try_unique_name(&dir, clean)?);
    let mut out = tokio::io::BufWriter::with_capacity(256 << 10, tokio::fs::File::create(&target).await?);
    let mut body = req.stream();
    let got: Res = async {
        while let Some(b) = body.next().await {
            out.write_all(&b?).await?;
        }
        out.flush().await?;
        Ok(())
    }
    .await;
    drop(out);
    if let Err(e) = got {
        let _ = std::fs::remove_file(&target);
        return Err(e);
    }
    let size = std::fs::metadata(&target)?.len();
    Ok((base_name(&target), size))
}
