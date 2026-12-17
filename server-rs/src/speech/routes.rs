// The routes of reading aloud: what's picked, the downloads, the voices, and a text said as WAV.
use super::download::{download, fetch_speech, model_of, state, stop_or_remove};
use super::prefs::{Prefs, clamp_rate, prefs, write_prefs};
use super::sound::wav;
use super::synthesize::{NOT_SET_UP, synthesize};
use super::voices::{MOST_CHARS, is_voice, kokoro_ready, ready, super_ready, voices};
use crate::base::*;
use crate::kokoro::is_kokoro_voice;
use crate::shared::sayable::Lang;
use crate::voice::fetching_engine;

fn json(status: u16, b: &impl serde::Serialize) -> Handled {
    Ok(Some(reply::whole(status, &[("content-type", "application/json; charset=utf-8")], js::json(b))))
}
/// The body as JSON; {} when it isn't any. Too much is an error.
async fn body(req: &Req, most: usize) -> Res<Value> {
    let b =
        req.bytes(most).await.map_err(|e| if e.message == "Too large" { Fail::new("Too much at once") } else { e })?;
    Ok(serde_json::from_slice(&b).unwrap_or_else(|_| json!({})))
}

/// /api/voice/speech, /supertonic, /kokoro, /voices and /speak. None: not one of them.
pub async fn handle_speech(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method(), req.path());
    let what = p.strip_prefix("/api/voice/").unwrap_or("");
    if what == "speech" {
        if method == "GET" {
            return json(200, &state());
        }
        if method == "PUT" {
            let (b, now) = (body(req, 2000).await?, prefs());
            let s = |k: &str| b.get(k).and_then(Value::as_str);
            if b.get("voiceDe").is_some() && !s("voiceDe").is_some_and(is_voice) {
                return json(
                    400,
                    &json!({ "error": "German is read by a Supertonic voice (F1 to F5, M1 to M5): Kokoro has no German." }),
                );
            }
            // (German kept as it was read: picking English's voice doesn't change it.)
            let de = s("voiceDe")
                .map(str::to_string)
                .or(now.voice_de.clone())
                .or_else(|| is_voice(&now.voice).then(|| now.voice.clone()));
            let voice = s("voice").filter(|v| is_voice(v) || is_kokoro_voice(v)).map(str::to_string);
            write_prefs(&Prefs {
                picked: now.picked || voice.is_some(),
                voice: voice.unwrap_or(now.voice),
                voice_de: de,
                rate: if b.get("rate").is_none() { now.rate } else { clamp_rate(&b["rate"]) },
                auto: b.get("auto").and_then(Value::as_bool).unwrap_or(now.auto),
            })?;
            return json(200, &state());
        }
    }
    if what == "supertonic" || what == "kokoro" {
        let model = model_of(what);
        if method == "POST" {
            let d = download();
            let under = d.as_ref().is_some_and(|d| d.error.is_none());
            if fetching_engine() && !under {
                return json(
                    409,
                    &json!({ "error": "Voice input's download is fetching the voice engine: wait for it, then try again." }),
                );
            }
            if d.as_ref().is_some_and(|d| d.error.is_none() && d.model != model) {
                return json(409, &json!({ "error": "Another download is under way: wait for it, or stop it." }));
            }
            if !under {
                fetch_speech(model);
                // (What began at once shows in the answer, as it did.)
                tokio::task::yield_now().await;
            }
            return json(200, &state());
        }
        if method == "DELETE" {
            // (A download under way is stopped, and what's whole of it stays for next time; a finished one is removed.)
            stop_or_remove(model);
            return json(200, &state());
        }
    }
    if what == "voices" && method == "GET" {
        return json(200, &voices(super_ready(), kokoro_ready()));
    }
    if what == "speak" && method == "POST" {
        let Ok(b) = body(req, MOST_CHARS * 4 + 1000).await else {
            return json(413, &json!({ "error": format!("At most {MOST_CHARS} characters at once.") }));
        };
        let text = js::trim(&js::text(&b["text"])).to_string();
        // (String(b.text || ""): what's false is nothing.)
        let text = if js::truthy(&b["text"]) { text } else { String::new() };
        if !ready() {
            return json(409, &json!({ "error": NOT_SET_UP, "setUp": true }));
        }
        if text.is_empty() {
            return json(400, &json!({ "error": "Nothing to say." }));
        }
        if js::len(&text) > MOST_CHARS {
            return json(413, &json!({ "error": format!("At most {MOST_CHARS} characters at once.") }));
        }
        let p = prefs();
        let voice = b["voice"].as_str().filter(|v| is_voice(v) || is_kokoro_voice(v));
        let rate = if b.get("rate").is_none() { p.rate } else { clamp_rate(&b["rate"]) };
        let lang = b["lang"].as_str().and_then(|l| (l == "de" || l == "en").then(|| Lang::parse(l)).flatten());
        let gone_req = req.clone();
        let gone = move || gone_req.gone.aborted();
        return match synthesize(&text, voice, rate, &gone, lang).await {
            // (The page may have stopped listening meanwhile: then there's no one to send it to.)
            _ if gone() => Ok(Some(reply::whole(200, &[], ""))),
            Ok(r) => {
                let (ms, voices) = (r.sound.ms.to_string(), r.voices.join(","));
                let headers = [
                    ("content-type", "audio/wav"),
                    ("cache-control", "no-store"),
                    ("x-speech-ms", ms.as_str()),
                    ("x-speech-voice", voices.as_str()),
                ];
                Ok(Some(reply::whole(200, &headers, wav(&r.sound.pcm, r.sound.rate))))
            }
            Err(e) => json(500, &json!({ "error": e.message })),
        };
    }
    Ok(None)
}
