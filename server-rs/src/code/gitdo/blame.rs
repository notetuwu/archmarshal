// Who last changed each line of a file (git blame), for the file's text as the editor has it now.
use super::file_start::file_start;
use super::paths::at;
use super::repo::repo_of;
use super::run::{G, Ran, bad, git, rd};
use super::said::why;
use super::types::*;
use crate::base::*;
use std::collections::HashMap;

pub const BOM: &str = "\u{FEFF}";
/// Text with its line ends as "\n" and without a byte-order mark (as the editor holds it).
pub fn lf(s: &str) -> String {
    s.strip_prefix(BOM).unwrap_or(s).replace("\r\n", "\n").replace('\r', "\n")
}

/// Who last changed each line of a file, as `git blame --porcelain` says, for the file's text as the editor has it
/// now (saved or not: lines not saved yet are "not committed yet"). Its lines are given the line ends and byte-order
/// mark of the file on disk, so they compare with what git has.
pub async fn blame(root: &str, b: &Value) -> Res<GitBlame> {
    repo_of(root).await?;
    let (full, rel) = at(root, &b["path"])?;
    let Value::String(now) = &b["text"] else { return Err(bad(400, "Say what the file holds now.")) };
    if js::len(now) > 6_000_000 {
        return Err(bad(413, "That file is too big to say who changed each line."));
    }
    // (Not on disk yet: as git has it.)
    let disk =
        file_start(&full, 65536).await.map(|(b, _)| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
    let mut text = lf(now);
    if disk.contains("\r\n") {
        text = text.replace('\n', "\r\n");
    }
    if disk.starts_with(BOM) {
        text = format!("{BOM}{text}");
    }
    let args = ["blame", "--porcelain", "--contents", "-", "--", &rel];
    let r = git(root, &args, G { input: Some(&text), ..rd(30_000) }).await;
    drop(text);
    if !r.ok {
        if re!(
            r"(?i)no such path|does not have any commits|bad revision|no such ref|unknown revision|not have any commits"
        )
        .is_match(&r.err)
        {
            return Ok(GitBlame { none: Some(true), ..GitBlame::default() });
        }
        return Err(why(&r, "Reading who changed each line"));
    }
    let mut commits: Vec<BlameCommit> = vec![];
    let mut index: HashMap<String, usize> = HashMap::new();
    let mut lines: Vec<i64> = vec![];
    let (mut cur, mut fin): (i64, usize) = (-1, 0);
    for l in r.out.split('\n') {
        if l.starts_with('\t') {
            if fin > 0 {
                if lines.len() < fin {
                    lines.resize(fin, -1);
                }
                lines[fin - 1] = cur;
            }
            continue;
        }
        if let Some(h) = re!(r"^([0-9a-f]{40}) \d+ (\d+)").captures(l) {
            fin = h[2].parse().unwrap_or(0);
            let id = &h[1];
            if id.bytes().all(|c| c == b'0') {
                cur = -1;
                continue;
            }
            let i = *index.entry(id.to_string()).or_insert_with(|| {
                commits.push(BlameCommit { id: id.to_string(), ..BlameCommit::default() });
                commits.len() - 1
            });
            cur = i as i64;
            continue;
        }
        if cur < 0 {
            continue;
        }
        let (key, val) = match l.find(' ') {
            Some(sp) if sp > 0 => (&l[..sp], l[sp + 1..].strip_suffix('\r').unwrap_or(&l[sp + 1..])),
            _ => (l, ""),
        };
        let c = &mut commits[cur as usize];
        match key {
            "author" => c.author = val.into(),
            "author-mail" => {
                let v = val.strip_prefix('<').unwrap_or(val);
                c.email = v.strip_suffix('>').unwrap_or(v).into();
            }
            "author-time" => c.at = ms_of(val),
            "summary" => c.subject = val.into(),
            _ => {}
        }
    }
    // The whole message of each commit (the hover shows it), and who "you" are.
    let ids: Vec<String> = commits.iter().take(600).map(|c| c.id.clone()).collect();
    let show = async {
        if ids.is_empty() {
            return Ran { ok: true, ..Ran::default() };
        }
        let mut args = vec!["show", "-s", "--format=%x1e%H%x1f%B"];
        args.extend(ids.iter().map(String::as_str));
        git(root, &args, rd(20_000)).await
    };
    let (msgs, me) = tokio::join!(show, git(root, &["config", "user.name"], rd(5000)));
    let mut body: HashMap<&str, &str> = HashMap::new();
    for block in msgs.out.split('\x1e').skip(1) {
        let (id, m) = block.split_once('\x1f').unwrap_or((js::slice(block, 0, -1), block));
        body.insert(id, js::trim(m));
    }
    let name = js::trim(&me.out);
    for c in &mut commits {
        let m = body.get(c.id.as_str()).copied().filter(|m| !m.is_empty()).unwrap_or(&c.subject).to_string();
        c.message = if js::len(&m) > 3000 { format!("{}…", js::cut(&m, 3000)) } else { m };
        if !name.is_empty() && c.author == name {
            c.mine = Some(true);
        }
    }
    Ok(GitBlame { commits, lines, none: None })
}
