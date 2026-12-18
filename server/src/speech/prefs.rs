// What's picked for reading aloud (the voices, how fast, whether answers are read by themselves), kept in
// data/voice/speech.json, and which voice says a sentence in a language.
use super::voices::{is_voice, kokoro_ready, super_ready};
use crate::base::*;
use crate::kokoro::{KOKORO_DEFAULT, is_kokoro_voice};
use crate::shared::sayable::Lang;
use std::cell::RefCell;
use std::path::PathBuf;

/// voice: English's (either engine's; it was the only one before there were two, and stays German's then too);
/// voice_de: German's, once picked; picked: English's voice was chosen by the person (before there was this mark: any
/// but the first voice, F1, which was everyone's to start with).
#[derive(Clone, Debug, PartialEq)]
pub struct Prefs {
    pub voice: String,
    pub voice_de: Option<String>,
    pub picked: bool,
    pub rate: f64,
    pub auto: bool,
}
impl Prefs {
    pub fn json(&self) -> Value {
        let mut v = json!({ "voice": self.voice });
        if let Some(d) = &self.voice_de {
            v["voiceDe"] = json!(d);
        }
        v["picked"] = json!(self.picked);
        v["rate"] = number(self.rate);
        v["auto"] = json!(self.auto);
        v
    }
}
/// A number as JavaScript writes it (1, not 1.0).
pub fn number(n: f64) -> Value {
    if n.fract() == 0.0 && n.abs() < 1e15 { json!(n as i64) } else { json!(n) }
}
fn file() -> PathBuf {
    crate::store::data().join("voice").join("speech.json")
}
thread_local! {
    /// As last read or written (only Archmarshal writes the file): a sentence read aloud asks several times.
    static KEPT: RefCell<Option<(PathBuf, Prefs)>> = const { RefCell::new(None) };
}
pub fn prefs() -> Prefs {
    let f = file();
    if let Some(p) = KEPT.with_borrow(|k| k.as_ref().filter(|k| k.0 == f).map(|k| k.1.clone())) {
        return p;
    }
    let p = read_prefs(&f);
    KEPT.set(Some((f, p.clone())));
    p
}
fn read_prefs(f: &std::path::Path) -> Prefs {
    let p = std::fs::read(f).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).unwrap_or(Value::Null);
    let s = |k: &str| p.get(k).and_then(Value::as_str).map(str::to_string);
    let voice = s("voice").filter(|v| is_voice(v) || is_kokoro_voice(v)).unwrap_or_else(|| "F1".into());
    Prefs {
        voice_de: s("voiceDe").filter(|v| is_voice(v)),
        picked: p.get("picked").and_then(Value::as_bool).unwrap_or(voice != "F1"),
        rate: clamp_rate(p.get("rate").unwrap_or(&Value::Null)),
        auto: p.get("auto") == Some(&Value::Bool(true)),
        voice,
    }
}
pub fn clamp_rate(r: &Value) -> f64 {
    // (Number(undefined) is NaN, Number(null) 0: both 1.)
    let n = if r.is_null() { f64::NAN } else { js::number(r) };
    if n.is_finite() && n > 0.0 { n.clamp(0.5, 2.0) } else { 1.0 }
}
pub fn write_prefs(p: &Prefs) -> Res {
    let f = file();
    std::fs::create_dir_all(f.parent().unwrap_or(&f))?;
    KEPT.set(None);
    std::fs::write(&f, js::json(&p.json()))?;
    Ok(())
}

/// The voice that says a sentence in `lang`: the one asked for when it speaks that language, else the one picked for
/// it, else what's there (English: Kokoro's George, else Supertonic; German: Supertonic, else a Kokoro voice, which
/// has no German and reads it as English would). None: nothing is downloaded.
pub fn voice_for(lang: Lang, asked: Option<&str>) -> Option<String> {
    let (s, k) = (super_ready(), kokoro_ready());
    let usable = |v: &str| (is_voice(v) && s) || (is_kokoro_voice(v) && k && lang == Lang::En);
    if let Some(a) = asked.filter(|a| usable(a)) {
        return Some(a.to_string());
    }
    let p = prefs();
    if lang == Lang::En {
        return if usable(&p.voice) {
            Some(p.voice)
        } else if k {
            Some(KOKORO_DEFAULT.into())
        } else if s {
            Some(p.voice_de.unwrap_or_else(|| "F1".into()))
        } else {
            None
        };
    }
    let de = p.voice_de.clone().or_else(|| is_voice(&p.voice).then(|| p.voice.clone()));
    if s {
        return Some(de.unwrap_or_else(|| {
            if is_kokoro_voice(&p.voice) && p.voice.as_bytes().get(1) == Some(&b'm') { "M1" } else { "F1" }.into()
        }));
    }
    k.then(|| if is_kokoro_voice(&p.voice) { p.voice } else { KOKORO_DEFAULT.into() })
}
