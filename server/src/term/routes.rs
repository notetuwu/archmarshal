// The REST half of /api/term: the shells, the saved terminals (with a password kept for one), and the sessions.
use super::chat_tools::term_shells;
use super::saved::{read_saved, saved_from, values, write_saved};
use super::secrets::{forget, ids, password_in, read_secrets, store_secret, write_secrets};
use super::sessions::{all, get, info, kill, start};
use super::shells::bad;
use crate::base::reply::reply;
use crate::base::{Handled, Rc, Req, Value, js, json};

pub async fn handle_term(req: &Rc<Req>) -> Handled {
    match routes(req).await {
        Err(e) if e.is("Bad") => reply(400, &json!({ "error": e.message })),
        r => r,
    }
}

/// The id at the end of `prefix…`, when it's made of word characters and dashes only.
fn id_after<'a>(p: &'a str, prefix: &str) -> Option<&'a str> {
    let id = p.strip_prefix(prefix)?;
    (!id.is_empty() && id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')).then_some(id)
}

async fn routes(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method(), req.path());
    if p == "/api/term/shells" && method == "GET" {
        return reply(200, &json!({ "shells": term_shells() }));
    }
    if p == "/api/term/secrets" && method == "GET" {
        return reply(200, &json!({ "ids": ids(&read_secrets()) }));
    }
    if let Some(id) = id_after(p, "/api/term/secrets/").filter(|_| method == "DELETE") {
        let mut map = read_secrets();
        if !map.get(id).is_some_and(js::truthy) {
            return Err(bad("No password is kept for that terminal."));
        }
        map.shift_remove(id);
        forget(id);
        write_secrets(&map)?;
        return reply(200, &json!({ "ok": true, "ids": ids(&map) }));
    }
    if p == "/api/term/saved" && method == "GET" {
        return reply(200, &json!({ "saved": values(&read_saved()) }));
    }
    if p == "/api/term/saved" && method == "POST" {
        let b = req.json().await?;
        let mut list = read_saved();
        let s = saved_from(&b, &js::uuid())?;
        if list.iter().any(|e| e.name == s.name) {
            return Err(bad(format!("A terminal is already saved as \"{}\".", s.name)));
        }
        let enc = password_in(&b).await?;
        let id = s.id.clone();
        list.push(s);
        write_saved(&list)?;
        if let Some((enc, pw)) = enc {
            store_secret(&id, enc, pw)?;
        }
        return reply(200, &json!({ "saved": values(&list), "ids": ids(&read_secrets()) }));
    }
    if let Some(id) = id_after(p, "/api/term/saved/") {
        return saved_one(req, id).await;
    }
    if p == "/api/term" && method == "GET" {
        let list: Vec<_> = all().iter().map(|s| info(&s.borrow())).collect();
        return reply(200, &json!({ "sessions": list }));
    }
    if p == "/api/term" && method == "POST" {
        let s = start(&req.json().await?)?;
        return reply(200, &json!({ "session": info(&s.borrow()) }));
    }
    let Some(id) = id_after(p, "/api/term/") else { return Ok(None) };
    match method {
        // (A tab renamed: the session's title, which a chat names it by too.)
        "PATCH" => {
            let b = req.json().await?;
            let s = get(id).ok_or_else(|| bad("That terminal is gone."))?;
            let title = match b.get("title") {
                Some(Value::String(t)) => js::cut(js::trim(&re!(r"[\x00-\x1f]+").replace_all(t, " ")), 60).to_string(),
                _ => String::new(),
            };
            if title.is_empty() {
                return Err(bad("Give the terminal a name."));
            }
            s.borrow_mut().title = title;
            let view = info(&s.borrow());
            reply(200, &json!({ "session": view }))
        }
        "DELETE" => {
            let s = get(id).ok_or_else(|| bad("That terminal is gone."))?;
            kill(&s);
            reply(200, &json!({ "ok": true }))
        }
        _ => Ok(None),
    }
}

/// /api/term/saved/:id — changed or deleted.
async fn saved_one(req: &Rc<Req>, id: &str) -> Handled {
    let mut list = read_saved();
    let Some(i) = list.iter().position(|e| e.id == id) else {
        return Err(bad("That saved terminal is gone."));
    };
    match req.method() {
        "PATCH" => {
            let b = req.json().await?;
            let next = saved_from(&b, &list[i].id)?;
            if list.iter().enumerate().any(|(j, e)| j != i && e.name == next.name) {
                return Err(bad(format!("A terminal is already saved as \"{}\".", next.name)));
            }
            let enc = password_in(&b).await?;
            let nid = next.id.clone();
            list[i] = next;
            write_saved(&list)?;
            if let Some((enc, pw)) = enc {
                store_secret(&nid, enc, pw)?;
            }
            reply(200, &json!({ "saved": values(&list), "ids": ids(&read_secrets()) }))
        }
        "DELETE" => {
            list.remove(i);
            write_saved(&list)?;
            let mut map = read_secrets();
            if map.get(id).is_some_and(js::truthy) {
                map.shift_remove(id);
                forget(id);
                write_secrets(&map)?;
            }
            reply(200, &json!({ "ok": true, "ids": ids(&map) }))
        }
        // (The TypeScript took the request and never answered it: left to the routes after, which say it isn't one.)
        _ => Ok(None),
    }
}
