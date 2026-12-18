// Supertonic in the voice worker. Told a piece of text, its language, voice and speed, it says the sound (float samples
// at 44.1 kHz). The text is prepared as Supertone's own example prepares it (its helper.js, MIT), then goes through
// four models: how long each letter lasts, the text's meaning, the sound's shape made out of noise in STEPS steps,
// and the sound itself.
use crate::voice::worker::model::{Part, Ran, session};
use ort::session::Session;
use ort::value::{DynValue, Tensor};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use unicode_normalization::UnicodeNormalization;

pub struct Supertonic {
    pub(super) dp: Session,
    pub(super) te: Session,
    pub(super) ve: Session,
    pub(super) vo: Session,
    pub(super) cfg: Value,
    pub(super) indexer: Vec<i64>,
    pub(super) dir: PathBuf,
    pub(super) steps: u64,
    pub(super) styles: HashMap<String, (DynValue, DynValue)>,
    pub(super) seed: [u64; 2],
}
fn read(dir: &Path, f: &str) -> Result<Value, String> {
    let b = std::fs::read(dir.join(f)).map_err(|e| e.to_string())?;
    serde_json::from_slice(&b).map_err(|e| e.to_string())
}
const SWAP: [(&str, &str); 20] = [
    ("\u{2013}", "-"),
    ("\u{2011}", "-"),
    ("\u{2014}", "-"),
    ("_", " "),
    ("\u{201C}", "\""),
    ("\u{201D}", "\""),
    ("\u{2018}", "'"),
    ("\u{2019}", "'"),
    ("\u{00B4}", "'"),
    ("`", "'"),
    ("[", " "),
    ("]", " "),
    ("|", " "),
    ("/", " "),
    ("#", " "),
    ("\u{2192}", " "),
    ("\u{2190}", " "),
    ("@", " at "),
    ("e.g.,", "for example, "),
    ("i.e.,", "that is, "),
];
pub fn prepare(text: &str, lang: &str) -> String {
    let t: String = text.nfkd().collect();
    let mut t = crate::re!(r"\p{Extended_Pictographic}").replace_all(&t, "").into_owned();
    for (a, b) in SWAP {
        t = t.replace(a, b);
    }
    let t = crate::re!(r"[\u{2665}\u{2606}\u{2661}\u{00A9}\\]").replace_all(&t, "");
    let t = crate::re!(r" ([,.!?;:'])").replace_all(&t, "$1");
    let t = crate::re!(r#""{2,}"#).replace_all(&t, "\"");
    let t = crate::re!(r"'{2,}").replace_all(&t, "'");
    let t = crate::re!(r"\s+").replace_all(&t, " ");
    let mut t = crate::base::js::trim(&t).to_string();
    if !crate::re!(r#"[.!?;:,'"')\]}\u{2026}\u{3002}\u{300D}\u{300F}\u{3011}\u{3009}\u{300B}\u{203A}\u{00BB}]$"#)
        .is_match(&t)
    {
        t.push('.');
    }
    format!("<{lang}>{t}</{lang}>")
}

impl Supertonic {
    pub fn load(dir: &Path, steps: u64) -> Result<Supertonic, String> {
        let at = |n: &str| session(&dir.join(format!("onnx/{n}.onnx")));
        let indexer = read(dir, "onnx/unicode_indexer.json")?
            .as_array()
            .map(|a| a.iter().map(|v| v.as_i64().unwrap_or(-1)).collect())
            .unwrap_or_default();
        let mut seed = [0u8; 16];
        let _ = getrandom::fill(&mut seed);
        let mut s = Supertonic {
            dp: at("duration_predictor")?,
            te: at("text_encoder")?,
            ve: at("vector_estimator")?,
            vo: at("vocoder")?,
            cfg: read(dir, "onnx/tts.json")?,
            indexer,
            dir: dir.to_path_buf(),
            steps,
            styles: HashMap::new(),
            seed: [
                u64::from_le_bytes(seed[..8].try_into().unwrap()) | 1,
                u64::from_le_bytes(seed[8..].try_into().unwrap()),
            ],
        };
        // (The first run is slow: done now, on a word, so the first sentence isn't.)
        s.say("Hi.", "en", "F1", 1.0)?;
        Ok(s)
    }
    /// Math.random(): xorshift128+, as V8 has it.
    fn random(&mut self) -> f64 {
        let [mut s1, s0] = self.seed;
        self.seed[0] = s0;
        s1 ^= s1 << 23;
        s1 ^= s1 >> 17;
        s1 ^= s0;
        s1 ^= s0 >> 26;
        self.seed[1] = s1;
        (self.seed[0] >> 11) as f64 / (1u64 << 53) as f64
    }
    pub(super) fn randn(&mut self) -> f64 {
        let mut u = 0.0;
        while u == 0.0 {
            u = self.random();
        }
        (-2.0 * u.ln()).sqrt() * (2.0 * std::f64::consts::PI * self.random()).cos()
    }
    pub(super) fn style(&mut self, id: &str) -> Result<(), String> {
        if self.styles.contains_key(id) {
            return Ok(());
        }
        let j = read(&self.dir, &format!("voice_styles/{id}.json"))?;
        let tensor = |v: &Value| -> Result<DynValue, String> {
            let mut data = Vec::new();
            flat(&v["data"], &mut data);
            let dims: Vec<usize> = v["dims"]
                .as_array()
                .map(|a| a.iter().map(|d| d.as_u64().unwrap_or(0) as usize).collect())
                .unwrap_or_default();
            Ok(Tensor::from_array((dims, data)).map_err(|e| e.to_string())?.into_dyn())
        };
        let st = (tensor(&j["style_ttl"])?, tensor(&j["style_dp"])?);
        self.styles.insert(id.to_string(), st);
        Ok(())
    }
}
fn flat(v: &Value, out: &mut Vec<f32>) {
    match v {
        Value::Array(a) => a.iter().for_each(|x| flat(x, out)),
        x => out.push(x.as_f64().unwrap_or(f64::NAN) as f32),
    }
}

impl Part for Supertonic {
    fn run(&mut self, head: &Value, _data: Vec<f32>) -> Ran {
        let s = |k: &str| head[k].as_str().unwrap_or("").to_string();
        let (pcm, rate) = self.say(&s("text"), &s("lang"), &s("voice"), head["speed"].as_f64().unwrap_or(1.0))?;
        Ok((json!({ "type": "audio", "rate": rate }), pcm))
    }
}
