// The locked pictures program started for pictures.rs: what it's sent goes over its input in turn, its answers are
// read as they come, and when it goes down those it was making go again, each alone.
use super::pictures::{Child, Waiting, Whose, end, next, unreadable, with};
use crate::base::*;
use crate::locked::{LockOpts, Program, start_locked};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::mpsc;

pub(super) async fn start(whose: Whose) -> Result<Rc<Child>, Fail> {
    let run = with(whose, |p| {
        p.run += 1;
        p.run
    });
    let got = start_locked(Program::Pictures, LockOpts { memory: 512 }).await;
    let locked = match got {
        Ok(l) => l,
        Err(e) => {
            with(whose, |p| p.child = None);
            return Err(e);
        }
    };
    let Some((mut input, mut output)) = locked.pipes() else {
        locked.kill();
        with(whose, |p| p.child = None);
        return Err(unreadable());
    };
    let (send, mut queue) = mpsc::unbounded_channel::<Vec<u8>>();
    go(async move {
        while let Some(f) = queue.recv().await {
            if input.write_all(&f).await.is_err() {
                break;
            }
        }
    });
    let l2 = locked.clone();
    go(async move {
        // Its answers, as they come.
        while let Ok((head, body)) = read(&mut output).await {
            let m: Value = serde_json::from_slice(&head).unwrap_or_default();
            let Some(w) = end(whose, m["id"].as_u64().unwrap_or(0)) else { continue };
            let got = match m["error"].as_str() {
                None => Ok(body),
                Some(e) => Err(Fail::new(if e.is_empty() { "That picture couldn't be read." } else { e })),
            };
            let _ = w.done.send(got);
        }
        l2.kill();
        l2.ended().await;
        down(whose, run);
    });
    Ok(Rc::new(Child { locked, send }))
}
async fn read(from: &mut tokio::process::ChildStdout) -> std::io::Result<(Vec<u8>, Vec<u8>)> {
    let n = from.read_u32_le().await? as usize;
    let mut head = vec![0; n.min(1 << 20)];
    from.read_exact(&mut head).await?;
    let n = from.read_u32_le().await? as usize;
    let mut body = vec![0; n.min(256 << 20)];
    from.read_exact(&mut body).await?;
    Ok((head, body))
}

/// It went down (or was ended): those it was making go again, each alone, or fail when they were alone already.
fn down(whose: Whose, run: u64) {
    let was = with(whose, |p| {
        if p.run != run {
            return vec![];
        }
        p.child = None;
        let mut was: Vec<(u64, Waiting)> = p.on.drain().collect();
        was.sort_by_key(|w| w.0);
        was
    });
    let n = was.len();
    let mut again = vec![];
    for (_, mut w) in was {
        if let Some(t) = w.late.take() {
            t.stop();
        }
        if w.alone || n == 1 {
            let _ = w.done.send(Err(unreadable()));
        } else {
            w.alone = true;
            again.push(w);
        }
    }
    with(whose, |p| {
        for w in again.into_iter().rev() {
            p.line.push_front(w);
        }
    });
    next(whose);
}
