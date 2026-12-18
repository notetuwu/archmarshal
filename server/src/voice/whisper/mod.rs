// Whisper "base" in the voice worker, as transformers.js ran it: log-mel features (mel.rs), the encoder, then the merged
// decoder with its cache, greedily, with the tokens it may not say suppressed and no four tokens said twice over; the
// language (English or German) its own guess from the start of the sound unless it's given. Text: tokens.rs.
mod generate;
mod mel;
mod tokens;

use crate::voice::worker::model::{Part, Ran, session};
use ort::session::Session;
use ort::session::SessionInputValue;
use ort::value::{DynValue, Tensor};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::Path;
use tokens::Tokens;

const LANGUAGES: [(&str, &str); 2] = [("en", "english"), ("de", "german")];
const NGRAM: usize = 4;

pub struct Whisper {
    encoder: Session,
    decoder: Session,
    tokens: Tokens,
    layers: usize,
    heads: usize,
    head_dim: usize,
    start: i64,
    eos: i64,
    no_timestamps: i64,
    transcribe: i64,
    lang_ids: HashMap<String, i64>,
    suppress: Vec<i64>,
    begin_suppress: Vec<i64>,
}

fn read(dir: &Path, f: &str) -> Result<Value, String> {
    let t = std::fs::read(dir.join(f)).map_err(|e| e.to_string())?;
    serde_json::from_slice(&t).map_err(|e| e.to_string())
}
fn ids(v: &Value) -> Vec<i64> {
    v.as_array().map(|a| a.iter().filter_map(Value::as_i64).collect()).unwrap_or_default()
}

impl Whisper {
    pub fn load(dir: &Path) -> Result<Whisper, String> {
        let (config, gen_cfg) = (read(dir, "config.json")?, read(dir, "generation_config.json")?);
        let d_model = config["d_model"].as_u64().unwrap_or(512) as usize;
        let heads = config["decoder_attention_heads"].as_u64().unwrap_or(8) as usize;
        let lang_ids = gen_cfg["lang_to_id"]
            .as_object()
            .map(|o| o.iter().map(|(k, v)| (k.clone(), v.as_i64().unwrap_or(0))).collect())
            .unwrap_or_default();
        let mut w = Whisper {
            encoder: session(&dir.join("onnx/encoder_model.onnx"))?,
            decoder: session(&dir.join("onnx/decoder_model_merged.onnx"))?,
            tokens: Tokens::read(&read(dir, "tokenizer.json")?),
            layers: config["decoder_layers"].as_u64().unwrap_or(6) as usize,
            heads,
            head_dim: d_model / heads.max(1),
            start: gen_cfg["decoder_start_token_id"].as_i64().unwrap_or(50258),
            eos: gen_cfg["eos_token_id"].as_i64().unwrap_or(50257),
            no_timestamps: gen_cfg["no_timestamps_token_id"].as_i64().unwrap_or(50363),
            transcribe: gen_cfg["task_to_id"]["transcribe"].as_i64().unwrap_or(50359),
            lang_ids,
            suppress: ids(&gen_cfg["suppress_tokens"]),
            begin_suppress: ids(&gen_cfg["begin_suppress_tokens"]),
        };
        // (The first run is slow: done here, on a moment of silence, so the person's first words aren't.)
        let _ = w.transcribe(&vec![0f32; 16000], Some("english"), 4);
        Ok(w)
    }

    fn encode(&mut self, audio: &[f32]) -> Result<DynValue, String> {
        let f = mel::features(audio);
        let input = Tensor::from_array(([1usize, mel::MELS, mel::FRAMES], f)).map_err(|e| e.to_string())?;
        let mut out = self.encoder.run(ort::inputs!["input_features" => input]).map_err(|e| e.to_string())?;
        out.remove("last_hidden_state").ok_or_else(|| "The encoder said nothing.".to_string())
    }

    /// One step of the decoder: the logits of its last position, and the cache for the next.
    fn step(&mut self, hidden: &DynValue, input: &[i64], past: Option<Cache>) -> Result<(Vec<f32>, Cache), String> {
        let e = |e: ort::Error| e.to_string();
        let names: Vec<String> = (0..self.layers)
            .flat_map(|l| {
                ["decoder", "encoder"]
                    .into_iter()
                    .flat_map(move |side| ["key", "value"].map(|kv| format!("{l}.{side}.{kv}")))
            })
            .collect();
        let empty = [1usize, self.heads, 0, self.head_dim];
        let mut out = {
            let mut inputs: Vec<(String, SessionInputValue)> = Vec::new();
            inputs.push((
                "input_ids".into(),
                Tensor::from_array(([1usize, input.len()], input.to_vec())).map_err(e)?.into(),
            ));
            inputs.push(("encoder_hidden_states".into(), hidden.into()));
            for n in &names {
                let v: SessionInputValue = match past.as_ref().and_then(|p| p.get(n)) {
                    Some(v) => v.into(),
                    None => Tensor::<f32>::from_array((empty, Vec::<f32>::new())).map_err(e)?.into(),
                };
                inputs.push((format!("past_key_values.{n}"), v));
            }
            let cached = Tensor::from_array(([1usize], vec![past.is_some()])).map_err(e)?;
            inputs.push(("use_cache_branch".into(), cached.into()));
            self.decoder.run(inputs).map_err(e)?
        };
        let logits = out.remove("logits").ok_or("No logits.")?;
        let (shape, data) = logits.try_extract_tensor::<f32>().map_err(e)?;
        let vocab = shape[shape.len() - 1] as usize;
        let last = data[data.len() - vocab..].to_vec();
        let mut past = past.unwrap_or_default();
        let mut cache = Cache::new();
        for n in names {
            // (The encoder's part doesn't change: the first step's is kept, as transformers.js does.)
            let kept = if n.contains("encoder") { past.remove(&n) } else { None };
            if let Some(v) = kept.or_else(|| out.remove(format!("present.{n}"))) {
                cache.insert(n, v);
            }
        }
        Ok((last, cache))
    }
}
type Cache = HashMap<String, DynValue>;

impl Part for Whisper {
    fn run(&mut self, head: &Value, data: Vec<f32>) -> Ran {
        let language = head["language"].as_str().filter(|l| !l.is_empty());
        // (No more words than fit into the time: a short or quiet piece can set the model stammering on and on.)
        let most = (data.len() as f64 / 16000.0 * 7.0).ceil() as usize + 16;
        let (text, language) = self.transcribe(&data, language, most)?;
        Ok((json!({ "type": "text", "text": text, "language": language }), Vec::new()))
    }
}
