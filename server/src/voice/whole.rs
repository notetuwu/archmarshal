// The whole recording heard at once when it stops: the model writes each sentence's capitals and punctuation knowing
// what came before and after, which the pieces heard while it was spoken couldn't.
use super::files::RATE;
use super::levels::{lost, spoken, voiced};
use super::model::{thread_engine, transcribe};
use super::session::{S, done_waiting, sofar};
use crate::base::*;
use crate::shared::voicetext::join_text;

/// The most that's heard in one go in the end: Parakeet hears a minute at once well (and quickly: 0.04 s for every
/// second on four cores); Whisper hears 30 s at a time.
fn whole_most() -> usize {
    if thread_engine().parakeet() { RATE * 60 } else { RATE * 28 }
}

/// The text of the whole recording, heard at once (from a little before the first word to a little after the last);
/// one longer than whole_most is heard in as few windows as fit, cut at its pauses, and joined. "" when nothing was
/// said. An error when the model fails, and None when it lost its way (the pieces heard so far are the text then).
pub async fn whole(s: &S) -> Res<Option<String>> {
    if !spoken(&s.borrow(), 0, s.borrow().length()) {
        return Ok(Some(String::new()));
    }
    s.borrow_mut().busy = true;
    let r = heard(s).await;
    s.borrow_mut().busy = false;
    done_waiting(s);
    r
}

async fn heard(s: &S) -> Res<Option<String>> {
    // From a little before the first word to a little after the last: 0.12 s and 0.2 s of the room, past any softer
    // sound next to them. More quiet around it makes Parakeet worse, the more so the shorter it is (measured on 168
    // short phrases, "Wait.", "Yo, are you here?", "Bist du da?", German-accented: with half a second on either side,
    // as it was, 30% of the words wrong and 26 phrases heard as nothing at all; like this 20% and one; Parakeet Ultra
    // 18% → 14%; and on the long sentences of the bench 6.3% → 4.6%, Ultra 4.2% → 3.9%).
    let (a, b) = { voiced(&s.borrow(), 0, s.borrow().length(), 6, 10, true) };
    let most = whole_most();
    let mut windows: Vec<(usize, usize, bool)> = Vec::new();
    let mut from = a;
    while from < b {
        if b - from <= most {
            windows.push((from, b, false));
            break;
        }
        // The last pause that still fits, or else (nobody paused for a minute) as far as fits.
        let fits: Vec<usize> =
            s.borrow().cuts.iter().copied().filter(|c| *c > from + RATE * 5 && *c <= from + most).collect();
        let to = fits.last().copied().unwrap_or(from + most);
        windows.push((from, to, fits.is_empty()));
        from = to;
    }
    let (mut text, mut forced) = (String::new(), false);
    for (from, to, cut_hard) in windows {
        if s.borrow().ended {
            return Ok(None);
        }
        if !spoken(&s.borrow(), from, to) {
            forced = cut_hard;
            continue;
        }
        let (audio, language) = { (s.borrow().audio[from..to].to_vec(), s.borrow().language.clone()) };
        let r = transcribe(audio, language).await?;
        if s.borrow().language.is_none() {
            s.borrow_mut().language = Some(r.language.clone()).filter(|l| !l.is_empty());
        }
        if std::env::var_os("PORTAL_VOICE_LOG").is_some_and(|v| !v.is_empty()) {
            let secs = (to - from) as f64 / RATE as f64;
            println!("voice: {} heard all {secs:.1} s in {} ms: {}", thread_engine().as_str(), r.ms, js::json(&r.text));
        }
        if lost(&r.text) {
            return Ok(None);
        }
        text = join_text(&text, &r.text, forced);
        forced = cut_hard;
    }
    // (Nothing at all, or less than half the words, where words were heard while it was spoken: the pieces are the
    // text then.)
    let count = |t: &str| t.split(char::is_whitespace).filter(|w| crate::re!(r"\p{L}").is_match(w)).count();
    let before = count(&sofar(&s.borrow()));
    let least = if before >= 4 { before as f64 / 2.0 } else { 1.0 };
    if before > 0 && (count(&text) as f64) < least {
        return Ok(None);
    }
    Ok(Some(text))
}
