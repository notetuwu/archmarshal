// Moving a piece of map data to another folder (Settings → Map data, a piece's folder changed with "Move the files"):
// on the same drive a rename, else a copy of every file (with progress, room checked first) and then the old ones
// deleted. A copy broken off leaves the old files as they were; what was copied stays and is overwritten next time.
use super::disks::same_drive;
use super::fetch::{Got, Speed, cancelled, room_for};
use crate::base::*;
use std::path::{Path, PathBuf};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

fn walk(dir: &Path, out: &mut Vec<(PathBuf, u64)>) -> Res {
    for d in std::fs::read_dir(dir)? {
        let d = d?;
        let (p, t) = (d.path(), d.file_type()?);
        if t.is_dir() {
            walk(&p, out)?;
        } else if t.is_file() {
            out.push((p.clone(), std::fs::metadata(&p)?.len()));
        }
    }
    Ok(())
}

/// Moves the folder `from` (and all in it) to `to`, merging into what's there.
pub async fn move_tree(from: &str, to: &str, signal: &Signal, tell: &dyn Fn(Got)) -> Res {
    let (from_p, to_p) = (Path::new(from), Path::new(to));
    if !from_p.exists() {
        return Ok(());
    }
    if files::text(files::resolve(from)).to_lowercase() == files::text(files::resolve(to)).to_lowercase() {
        return Ok(());
    }
    let parent = to_p.parent().map(files::text).unwrap_or_default();
    std::fs::create_dir_all(&parent)?;
    if !to_p.exists() && same_drive(from, &parent) && std::fs::rename(from, to).is_ok() {
        return Ok(());
    }
    let mut list = vec![];
    walk(from_p, &mut list)?;
    let total: u64 = list.iter().map(|f| f.1).sum();
    room_for(&parent, total as f64)?;
    let (mut done, mut told, mut speed) = (0i64, 0i64, Speed::default());
    let mut buf = vec![0u8; 4 << 20];
    for (file, _) in &list {
        let dest = to_p.join(file.strip_prefix(from_p).unwrap_or(file));
        if let Some(d) = dest.parent() {
            std::fs::create_dir_all(d)?;
        }
        let mut moving = dest.clone().into_os_string();
        moving.push(".moving");
        let moving = PathBuf::from(moving);
        let copied: Res = async {
            let mut r = tokio::fs::File::open(file).await?;
            let mut w = tokio::fs::File::create(&moving).await?;
            loop {
                if signal.aborted() {
                    return Err(cancelled());
                }
                let n = r.read(&mut buf).await?;
                if n == 0 {
                    break;
                }
                w.write_all(&buf[..n]).await?;
                done += n as i64;
                speed.add(n);
                if js::now() - told > 500 {
                    told = js::now();
                    tell(Got { done, total: total as i64, rate: speed.rate() });
                }
            }
            w.flush().await?;
            Ok(())
        }
        .await;
        if let Err(e) = copied {
            let _ = std::fs::remove_file(&moving);
            return Err(e);
        }
        let _ = std::fs::remove_file(&dest);
        std::fs::rename(&moving, &dest)?;
    }
    tell(Got { done, total: total as i64, rate: 0.0 });
    let _ = std::fs::remove_dir_all(from);
    Ok(())
}
