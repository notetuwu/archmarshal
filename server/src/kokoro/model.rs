// Kokoro in the voice worker: its model on four cores, loaded once, asked one piece at a time. The words are turned
// into its tokens here too (a dictionary lookup, a millisecond a sentence), with the dictionaries, the network and the
// voices' styles loaded when first needed and gone with the worker.
use crate::phonemes::{Guess, Lexicon, lexicon, load_guess, phonemize};
use crate::voice::worker::model::{Part, Ran, session};
use ort::session::Session;
use ort::value::Tensor;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

pub const RATE: u32 = 24000;

pub struct Kokoro {
    session: Session,
    dir: PathBuf,
    said: HashMap<&'static str, (Lexicon, Guess)>,
    vocab: Option<HashMap<char, i64>>,
    styles: HashMap<String, Vec<f32>>,
}
fn read_json(dir: &Path, f: &str) -> Result<Value, String> {
    let b = std::fs::read(dir.join(f)).map_err(|e| e.to_string())?;
    serde_json::from_slice(&b).map_err(|e| e.to_string())
}

impl Kokoro {
    pub fn load(dir: &Path) -> Result<Kokoro, String> {
        let mut k = Kokoro {
            session: session(&dir.join("model.onnx"))?,
            dir: dir.to_path_buf(),
            said: HashMap::new(),
            vocab: None,
            styles: HashMap::new(),
        };
        // (The first run is slow: done now, so the first sentence isn't.)
        k.say(&[50, 83, 54, 31], vec![0f32; 256], 1.0)?;
        Ok(k)
    }

    fn say(&mut self, ids: &[i64], style: Vec<f32>, speed: f32) -> Result<Vec<f32>, String> {
        let e = |e: ort::Error| e.to_string();
        let mut all = vec![0i64];
        all.extend(ids);
        all.push(0);
        let out = self
            .session
            .run(ort::inputs![
                "input_ids" => Tensor::from_array(([1usize, all.len()], all)).map_err(e)?,
                "style" => Tensor::from_array(([1usize, 256], style)).map_err(e)?,
                "speed" => Tensor::from_array(([1usize], vec![speed])).map_err(e)?,
            ])
            .map_err(e)?;
        Ok(out["waveform"].try_extract_tensor::<f32>().map_err(e)?.1.to_vec())
    }

    /// Text that's sayable already (no digits) as Kokoro's tokens, in the voice's accent: at most 510 of them.
    pub fn tokens(&mut self, text: &str, voice: &str) -> Result<(String, Vec<i64>), String> {
        if self.vocab.is_none() {
            let t = read_json(&self.dir, "tokenizer.json")?;
            let v = t["model"]["vocab"].as_object().ok_or("No vocabulary.")?;
            let mut m = HashMap::new();
            for (k, id) in v {
                let mut c = k.chars();
                if let (Some(ch), None, Some(id)) = (c.next(), c.next(), id.as_i64()) {
                    m.insert(ch, id);
                }
            }
            self.vocab = Some(m);
        }
        let accent = if voice.starts_with('b') { "gb" } else { "us" };
        if !self.said.contains_key(accent) {
            let lex = lexicon(
                read_json(&self.dir, &format!("misaki/{accent}_gold.json"))?,
                read_json(&self.dir, &format!("misaki/{accent}_silver.json"))?,
                accent == "gb",
            );
            let net = std::fs::read(self.dir.join(format!("guess/{accent}.safetensors"))).map_err(|e| e.to_string())?;
            let guess =
                load_guess(&net, &read_json(&self.dir, &format!("guess/{accent}.json"))?).map_err(|e| e.message)?;
            self.said.insert(accent, (lex, guess));
        }
        let (lex, guess) = &self.said[accent];
        let ps = phonemize(text, lex, guess, true);
        let vocab = self.vocab.as_ref().ok_or("No vocabulary.")?;
        let ids = ps.chars().filter_map(|c| vocab.get(&c).copied()).take(510).collect();
        Ok((ps, ids))
    }

    /// A voice's style for a text of `n` phonemes (each voice has one for every length, up to 510).
    fn style_of(&mut self, voice: &str, n: usize) -> Result<Vec<f32>, String> {
        if !self.styles.contains_key(voice) {
            let b = std::fs::read(self.dir.join(format!("voices/{voice}.bin"))).map_err(|e| e.to_string())?;
            let pack = b.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
            self.styles.insert(voice.to_string(), pack);
        }
        let pack = &self.styles[voice];
        let at = ((n as f64).min(pack.len() as f64 / 256.0) - 1.0).max(0.0) as usize;
        let mut s = pack.get(at * 256..(at * 256 + 256).min(pack.len())).unwrap_or(&[]).to_vec();
        s.resize(256, 0.0);
        Ok(s)
    }
}

impl Part for Kokoro {
    fn run(&mut self, head: &Value, _data: Vec<f32>) -> Ran {
        let (text, voice) = (head["text"].as_str().unwrap_or(""), head["voice"].as_str().unwrap_or(""));
        let (_, ids) = self.tokens(text, voice)?;
        if ids.is_empty() {
            return Ok((json!({ "type": "audio", "rate": RATE, "ms": 0 }), Vec::new()));
        }
        let style = self.style_of(voice, ids.len())?;
        let pcm = self.say(&ids, style, head["speed"].as_f64().unwrap_or(1.0) as f32)?;
        Ok((json!({ "type": "audio", "rate": RATE }), pcm))
    }
}
