// Turning a recording into text: a pass while it's spoken (settling a stretch or hearing the tail again), and the
// whole of it heard at once when it stops.
use super::files::RATE;
use super::levels::{cut_at, lost, spoken, voiced};
use super::model::{ready, thread_engine, transcribe};
use super::session::{S, done_waiting, say, sofar, tell};
use crate::base::*;
use crate::shared::voicetext::join_text;

/// How often the tail is heard again: Parakeet is quick enough for four times a second, Whisper for two.
fn every_ms() -> i64 {
    if thread_engine().parakeet() { 250 } else { 450 }
}
fn log_on() -> bool {
    std::env::var_os("PORTAL_VOICE_LOG").is_some_and(|v| !v.is_empty())
}
/// `void pass(s)`: what's checked and begun before its first wait happens at once, as in JavaScript.
pub fn pass_soon(s: &S) {
    if let Some(plan) = begin(s) {
        let s = s.clone();
        go(async move { hear(&s, plan).await });
    }
}
struct Plan {
    cut: usize,
    forced: bool,
    end: usize,
    to: usize,
    piece: Option<Vec<f32>>,
    language: Option<String>,
}

/// One pass: a stretch that ended with a pause is settled, or else the tail is heard again. Then the next, while
/// there's new sound.
pub async fn pass(s: &S) {
    if let Some(plan) = begin(s) {
        hear(s, plan).await;
    }
}
fn begin(s: &S) -> Option<Plan> {
    let (cut, forced, end, to, piece, sure_language);
    {
        let mut x = s.borrow_mut();
        if x.busy || x.ended || !ready() {
            return None;
        }
        // (Stopped: what's left is heard as one piece, pauses or not.)
        (cut, forced) = if x.stopping { (0, false) } else { cut_at(&x) };
        end = x.length();
        // (Nothing new since the last pass, and nothing to settle.)
        if cut == 0 && ((end - x.up_to) as f64) < RATE as f64 * 0.3 && !x.stopping {
            return None;
        }
        if cut == 0 && ((end - x.from) as f64) < RATE as f64 * 0.6 && !x.stopping {
            return None;
        }
        // (The tail is heard again twice a second at most: more would only keep the processor busy.)
        let wait = if cut > 0 || x.stopping { 0 } else { x.began + every_ms() - js::now() };
        if wait > 0 {
            if let Some(t) = x.again.take() {
                t.stop();
            }
            let again = s.clone();
            x.again = Some(after(wait as u64, move || pass_soon(&again)));
            return None;
        }
        x.busy = true;
        x.began = js::now();
        to = if cut > 0 { cut } else { end };
        // Which language: heard once there's a second or two, and once more when there's more to go by.
        let sure = x.language.is_some() && (x.language_at >= RATE * 4 || to - x.from < RATE * 4);
        sure_language = if sure { x.language.clone() } else { None };
        piece = if spoken(&x, x.from, to) {
            let (a, b) = voiced(&x, x.from.saturating_sub(RATE / 10), to, 15, 18, false);
            Some(x.audio[a..b].to_vec())
        } else {
            None
        };
    }
    Some(Plan { cut, forced, end, to, piece, language: sure_language })
}
async fn hear(s: &S, plan: Plan) {
    let Plan { cut, forced, end, to, piece, language: sure_language } = plan;
    let r: Res<String> = async {
        let mut text = String::new();
        if let Some(audio) = piece {
            let sure = sure_language.is_some();
            let r = transcribe(audio, sure_language).await?;
            let mut x = s.borrow_mut();
            if !sure {
                x.language = Some(r.language.clone()).filter(|l| !l.is_empty());
                x.language_at = to - x.from;
            }
            // (PORTAL_VOICE_LOG=1: how long each pass took, to compare the engines.)
            if log_on() {
                let secs = (to - x.from) as f64 / RATE as f64;
                let settled = if cut > 0 { " (settled)" } else { "" };
                println!(
                    "voice: {} heard {secs:.1} s in {} ms{settled}: {}",
                    thread_engine().as_str(),
                    r.ms,
                    js::json(&r.text)
                );
            }
            text = if lost(&r.text) { if cut > 0 { String::new() } else { x.tail.clone() } } else { r.text };
            // (Words don't go away: Parakeet now and then hears nothing at all in a stretch it heard words in a moment
            // ago, a little shorter (measured: "In which app I am right now." for 1.7 s of it, "" for 2.2 s). The
            // words stay.)
            if js::trim(&text).is_empty() && !js::trim(&x.tail).is_empty() {
                text = x.tail.clone();
            }
        }
        Ok(text)
    }
    .await;
    match r {
        Ok(text) => {
            if s.borrow().ended {
                s.borrow_mut().busy = false;
                done_waiting(s);
                return;
            }
            {
                let mut x = s.borrow_mut();
                if cut > 0 {
                    x.settled = join_text(&x.settled, &text, x.forced);
                    x.from = cut;
                    x.cuts.push(cut);
                    x.forced = forced;
                    x.tail = String::new();
                    x.up_to = x.up_to.max(cut);
                } else {
                    x.tail = text;
                    x.up_to = end;
                }
            }
            say(s);
        }
        Err(e) => tell(s, &json!({ "error": e.message })),
    }
    s.borrow_mut().busy = false;
    done_waiting(s);
    let (ended, stopping) = (s.borrow().ended, s.borrow().stopping);
    if !ended && !stopping {
        pass_soon(s);
    }
}
