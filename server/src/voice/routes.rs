// /api/voice and below: Settings → Voice input (the models, their downloads, the names to know) and the recordings.
use super::download::{engines, start_download, stop_or_remove};
use super::files::{MOST_SECONDS, NOT_SET_UP, RATE, VOICE_MODEL, VoiceEngine, choose, engine, here, voice_dir};
use super::model::{idle_soon, let_go, loading, ready, start_model, stay};
use super::names::{gather, known_names, own_words, words_file};
use super::passes::pass_soon;
use super::recording::{add_audio, drop_recording, finish, new_recording};
use super::session::{SESSIONS, sofar};
use crate::base::*;

pub fn json(status: u16, b: &impl serde::Serialize) -> Handled {
    Ok(Some(reply::whole(status, &[("content-type", "application/json; charset=utf-8")], js::json(b))))
}
async fn raw(req: &Req, most: usize) -> Res<bytes::Bytes> {
    req.bytes(most).await.map_err(|e| if e.message == "Too large" { Fail::new("Too much at once") } else { e })
}
async fn body(req: &Req, most: usize) -> Res<Value> {
    let b = raw(req, most).await?;
    if b.is_empty() {
        return Ok(json!({}));
    }
    Ok(serde_json::from_slice(&b)?)
}

/// /api/voice and below. None: not one of them.
pub async fn handle_voice(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method(), req.path());
    let rest: Vec<&str> = p["/api/voice".len().min(p.len())..].split('/').filter(|s| !s.is_empty()).collect();
    if method == "GET" && rest.is_empty() {
        let mut v = json!({ "model": VOICE_MODEL, "ready": ready() });
        if let Some(l) = loading() {
            v["loading"] = json!(l);
        }
        if let (Value::Object(v), Value::Object(e)) = (&mut v, engines()) {
            v.extend(e);
        }
        return json(200, &v);
    }
    // Settings → Voice input: which model, and each one's download (started, stopped, removed).
    if rest.len() == 1 && rest[0] == "engine" && method == "PUT" {
        let b = body(req, 1000).await?;
        let m = b["engine"].as_str().and_then(VoiceEngine::parse).unwrap_or(VoiceEngine::Whisper);
        if !here(m) {
            return json(400, &json!({ "error": format!("Download {} first.", m.name()) }));
        }
        choose(m);
        let_go();
        return json(200, &engines());
    }
    if let (1, Some(m)) = (rest.len(), rest.first().and_then(|r| VoiceEngine::parse(r))) {
        if method == "POST" {
            if !start_download(m) {
                return json(409, &json!({ "error": "Another download is under way: wait for it, or stop it." }));
            }
            // (What began at once shows in the answer, as it did.)
            tokio::task::yield_now().await;
            return json(200, &engines());
        }
        // (A download under way is stopped, and what's done of it stays for next time; a finished one is removed.)
        if method == "DELETE" {
            stop_or_remove(m);
            return json(200, &engines());
        }
    }
    // Settings → Voice input: the person's own names and words, and the ones it knows anyway.
    if rest.len() == 1 && rest[0] == "words" && (method == "GET" || method == "PUT") {
        if method == "PUT" {
            let b = body(req, 20_000).await?;
            let words: Vec<String> = b["words"]
                .as_array()
                .map(|a| {
                    let w =
                        a.iter().filter_map(Value::as_str).map(|w| js::trim(w).to_string()).filter(|w| !w.is_empty());
                    w.take(300).collect()
                })
                .unwrap_or_default();
            std::fs::create_dir_all(voice_dir())?;
            std::fs::write(words_file(), js::json(&json!({ "words": words })))?;
        }
        gather().await;
        let own: Vec<String> = own_words().iter().map(|w| w.to_lowercase()).collect();
        let known: Vec<String> =
            known_names().into_iter().filter(|n| !own.contains(&n.word.to_lowercase())).map(|n| n.word).collect();
        return json(200, &json!({ "words": own_words(), "known": known }));
    }
    // (A conversation is opening: the model is got ready while the microphone is asked for. Not on merely pointing at
    // the microphone, which kept 750 MB loaded for ten minutes for someone who never spoke.)
    if method == "GET" && rest.len() == 1 && rest[0] == "warm" {
        if engine().is_none() {
            return json(200, &json!({ "ready": false, "available": false }));
        }
        stay();
        start_model()?;
        idle_soon();
        return json(200, &json!({ "ready": ready(), "available": true }));
    }
    if method == "POST" && rest.len() == 1 && rest[0] == "start" {
        if engine().is_none() {
            return json(409, &json!({ "error": NOT_SET_UP, "setUp": true }));
        }
        let s = new_recording()?;
        let id = s.borrow().id.clone();
        return json(200, &json!({ "id": id, "ready": ready() }));
    }
    let s = SESSIONS.with_borrow(|m| m.get(rest.first().copied().unwrap_or("")).cloned());
    let Some(s) = s.filter(|_| rest.len() <= 2) else {
        if !rest.is_empty() {
            return json(404, &json!({ "error": "That recording isn't there (any more)." }));
        }
        return Ok(None);
    };
    let what = rest.get(1).copied().unwrap_or("");
    if method == "POST" && what == "audio" {
        let raw = raw(req, RATE * 2 * 30).await?;
        let n = raw.len() / 2;
        // (After stop: the recording is being heard as a whole, and what comes now isn't part of it.)
        if s.borrow().stopping {
            return json(200, &json!({ "ok": true }));
        }
        if s.borrow().length() + n > RATE * MOST_SECONDS {
            return json(413, &json!({ "error": "That's as long as a recording can be." }));
        }
        add_audio(&s, &raw);
        pass_soon(&s);
        return json(200, &json!({ "ok": true }));
    }
    if method == "GET" && what == "text" {
        let (out, r) = reply::stream(
            200,
            &[
                ("content-type", "text/event-stream"),
                ("cache-control", "no-cache"),
                ("connection", "keep-alive"),
                ("x-accel-buffering", "no"),
            ],
        );
        match loading() {
            Some(l) => out.event(&json!({ "loading": l })),
            None => out.write(": listening\n\n"),
        };
        if !s.borrow().last.is_empty() {
            let m = { json!({ "text": sofar(&s.borrow()), "settled": s.borrow().settled }) };
            out.event(&m);
        }
        s.borrow_mut().pages.push(out);
        return Ok(Some(r));
    }
    if method == "POST" && what == "stop" {
        return json(200, &finish(&s).await);
    }
    if method == "DELETE" && rest.len() == 1 {
        drop_recording(&s);
        return json(200, &json!({ "ok": true }));
    }
    Ok(None)
}
