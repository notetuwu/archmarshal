// A text made into one sound: piece by piece, each by the voice for its language, joined with short pauses.
use super::Sound;
use super::prefs::voice_for;
use super::sound::{pieces, resample, trim};
use super::thread::{idle_soon, stay_awake, super_say};
use crate::base::*;
use crate::kokoro::{is_kokoro_voice, kokoro_say};
use crate::shared::sayable::{Lang, language_of, sayable};

pub const NOT_SET_UP: &str = "Reading aloud needs a download first: Settings → Voice → Reading aloud.";

pub struct Said {
    pub sound: Sound,
    pub voices: Vec<String>,
}

/// The text as sound: each piece in turn (the worker has a line, so requests wait their turn), with a short pause
/// between them.
pub async fn synthesize(
    text: &str,
    voice: Option<&str>,
    rate: f64,
    gone: &dyn Fn() -> bool,
    around: Option<Lang>,
) -> Res<Said> {
    stay_awake();
    let (mut made, mut voices, mut ms): (Vec<(Vec<f32>, u32)>, Vec<String>, i64) = (Vec::new(), Vec::new(), 0);
    // (The language of the text around a piece: what the page says it is, else the whole text's. A piece that is mostly
    // a number and a currency has too few words of its own to tell.)
    let near = around.unwrap_or_else(|| language_of(text, None));
    let r: Res = async {
        for p in pieces(text) {
            // (The page stopped listening: the rest isn't made.)
            if gone() {
                break;
            }
            let lang = language_of(&p, Some(near));
            let Some(v) = voice_for(lang, voice) else { bail!("{NOT_SET_UP}") };
            // (Either engine reads words only: numbers, dates, money and units go to it as words, shared::sayable.)
            let r = if is_kokoro_voice(&v) {
                kokoro_say(&sayable(&p, lang), &v, rate as f32).await?
            } else {
                // (Speed: Supertonic's own pace is 1.05; the person's rate goes on top of it.)
                super_say(&sayable(&p, lang), lang.as_str(), &v, 1.05 * rate).await?
            };
            made.push((trim(&r.pcm, r.rate).to_vec(), r.rate));
            ms += r.ms;
            if !voices.contains(&v) {
                voices.push(v);
            }
        }
        Ok(())
    }
    .await;
    idle_soon();
    r?;
    // (One rate for all: Kokoro's 24 kHz is brought to Supertonic's 44.1 kHz when a text has both.)
    let sr = made.iter().map(|m| m.1).max().unwrap_or(44100);
    let mut pcm: Vec<f32> = Vec::new();
    for (i, (p, rate)) in made.iter().enumerate() {
        if i > 0 {
            pcm.extend(std::iter::repeat_n(0.0, (sr as f64 * 0.25).round() as usize));
        }
        if *rate == sr {
            pcm.extend(p);
        } else {
            pcm.extend(resample(p, *rate, sr));
        }
    }
    // (A pause at the end, as between two sentences: the page plays one answer's sentences one after the other.)
    pcm.extend(std::iter::repeat_n(0.0, (sr as f64 * 0.2).round() as usize));
    Ok(Said { sound: Sound { pcm, rate: sr, ms }, voices })
}
