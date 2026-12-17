// Whisper's transcript of a piece of sound: its language (given, or guessed from the first token after "start of
// transcript"), then the tokens one by one, each the likeliest that's allowed, until the end or the most there may be.
use super::{LANGUAGES, NGRAM, Whisper, mel};
use ort::value::DynValue;
use std::collections::HashMap;

impl Whisper {
    /// The text and the language (its name: "english", "german").
    pub fn transcribe(
        &mut self,
        audio: &[f32],
        language: Option<&str>,
        max_new: usize,
    ) -> Result<(String, String), String> {
        let hidden = self.encode(&audio[..audio.len().min(mel::SAMPLES)])?;
        let language = match language {
            Some(l) => l.to_string(),
            None => self.language_of(&hidden),
        };
        let code = LANGUAGES
            .iter()
            .find(|(c, n)| *n == language || *c == language)
            .map(|(c, _)| c.to_string())
            .or_else(|| self.lang_ids.contains_key(&format!("<|{language}|>")).then(|| language.clone()))
            .ok_or_else(|| format!("Language \"{language}\" is not supported."))?;
        let lang = self.lang_ids[&format!("<|{code}|>")];
        let init = [self.start, lang, self.transcribe, self.no_timestamps];
        let mut all = init.to_vec();
        let most = init.len() + max_new;
        let (mut logits, mut cache) = self.step(&hidden, &all, None)?;
        loop {
            for t in banned(&all) {
                set(&mut logits, t, f32::NEG_INFINITY);
            }
            for t in &self.suppress {
                set(&mut logits, *t, f32::NEG_INFINITY);
            }
            if all.len() == init.len() {
                for t in &self.begin_suppress {
                    set(&mut logits, *t, f32::NEG_INFINITY);
                }
            }
            let next = argmax(&logits) as i64;
            all.push(next);
            if all.len() >= most || next == self.eos {
                break;
            }
            (logits, cache) = self.step(&hidden, &[next], Some(cache))?;
        }
        let codes: Vec<String> =
            self.lang_ids.keys().map(|k| k.trim_start_matches("<|").trim_end_matches("|>").to_string()).collect();
        let text = self.tokens.text(&all, &codes);
        Ok((crate::base::js::trim(&text).to_string(), language))
    }

    /// Which of English and German is spoken: Whisper's own guess (its first word after "start of transcript").
    fn language_of(&mut self, hidden: &DynValue) -> String {
        let mut guess = || -> Result<String, String> {
            let (logits, _) = self.step(hidden, &[self.start], None)?;
            let (mut pick, mut most) = (LANGUAGES[0].1, f32::NEG_INFINITY);
            for (code, name) in LANGUAGES {
                let id = self.tokens.id(&format!("<|{code}|>")).ok_or("no such token")?;
                let v = logits.get(id as usize).copied().unwrap_or(f32::NAN);
                if v > most {
                    most = v;
                    pick = name;
                }
            }
            Ok(pick.to_string())
        };
        guess().unwrap_or_else(|_| LANGUAGES[0].1.to_string())
    }
}

fn set(logits: &mut [f32], t: i64, v: f32) {
    if let Some(x) = logits.get_mut(t as usize) {
        *x = v;
    }
}
/// The first of the likeliest.
fn argmax(v: &[f32]) -> usize {
    let (mut best, mut most) = (0, v.first().copied().unwrap_or(f32::NEG_INFINITY));
    for (i, x) in v.iter().enumerate().skip(1) {
        if *x > most {
            most = *x;
            best = i;
        }
    }
    best
}
/// The tokens that would say four tokens over again (NoRepeatNGramLogitsProcessor).
fn banned(ids: &[i64]) -> Vec<i64> {
    if ids.len() + 1 < NGRAM {
        return Vec::new();
    }
    let mut seen: HashMap<&[i64], Vec<i64>> = HashMap::new();
    for g in ids.windows(NGRAM) {
        seen.entry(&g[..NGRAM - 1]).or_default().push(g[NGRAM - 1]);
    }
    seen.get(&ids[ids.len() + 1 - NGRAM..]).cloned().unwrap_or_default()
}
