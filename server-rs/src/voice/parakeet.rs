// Parakeet in the voice worker: NVIDIA's Parakeet TDT 0.6B v3 (English, German and 23 more languages, with
// punctuation), in the ONNX export of onnx-asr (int8). The sound goes through three models: nemo128 turns it into 128
// mel bands, the encoder into one vector per 80 ms, and the decoder-joint, step by step, into the next token and how
// many of those steps it covers (that's TDT: it skips ahead instead of looking at every step). Parakeet Ultra (the same
// model trained further, in another export of the same layout) runs the same way, with its own two files.
use super::worker::model::{Part, Ran, session};
use ort::session::Session;
use ort::value::{DynValue, Tensor, TensorElementType, ValueType};
use serde_json::{Value, json};
use std::path::Path;

const MAX_PER_STEP: usize = 10;

pub struct Parakeet {
    pre: Session,
    enc: Session,
    dec: Session,
    vocab: Vec<Option<String>>,
    blank: usize,
    states: [Vec<usize>; 2],
    int64: bool,
}

/// An input's shape as the decoder says it takes it (its batch 1), else the usual one.
fn dims(dec: &Session, name: &str, fallback: [usize; 3]) -> Vec<usize> {
    let shape = dec.inputs().iter().find(|i| i.name() == name).and_then(|i| i.dtype().tensor_shape().cloned());
    match shape {
        None => fallback.to_vec(),
        Some(s) => s
            .iter()
            .enumerate()
            .map(|(k, d)| {
                if k == 1 {
                    1
                } else if *d >= 0 {
                    *d as usize
                } else {
                    fallback.get(k).copied().unwrap_or(1)
                }
            })
            .collect(),
    }
}

impl Parakeet {
    pub fn load(dir: &Path, encoder: &str, decoder: &str) -> Result<Parakeet, String> {
        let pre = session(&dir.join("nemo128.onnx"))?;
        let enc = session(&dir.join(encoder))?;
        let dec = session(&dir.join(decoder))?;
        let text = std::fs::read_to_string(dir.join("vocab.txt")).map_err(|e| e.to_string())?;
        let (mut vocab, mut blank) = (Vec::new(), 0);
        for line in text.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)) {
            let Some(i) = line.rfind(' ').filter(|i| *i > 0) else { continue };
            let tok = line[..i].replace('\u{2581}', " ");
            let Ok(id) = line[i + 1..].trim().parse::<usize>() else { continue };
            if id >= vocab.len() {
                vocab.resize(id + 1, None);
            }
            if tok == "<blk>" {
                blank = id;
            }
            vocab[id] = Some(tok);
        }
        // The decoder's memory (two LSTM states) and the integer type of its token input, from what it says it takes.
        let states = [dims(&dec, "input_states_1", [2, 1, 640]), dims(&dec, "input_states_2", [2, 1, 640])];
        let int64 = dec
            .inputs()
            .iter()
            .find(|i| i.name() == "targets")
            .is_some_and(|i| matches!(i.dtype(), ValueType::Tensor { ty: TensorElementType::Int64, .. }));
        let mut p = Parakeet { pre, enc, dec, vocab, blank, states, int64 };
        let _ = p.hear(vec![0f32; 16000]);
        Ok(p)
    }
}
/// A token or a count, in the integer type the decoder takes.
fn int_tensor(int64: bool, v: i64, shape: Vec<usize>) -> Result<DynValue, String> {
    let e = |e: ort::Error| e.to_string();
    Ok(if int64 {
        Tensor::from_array((shape, vec![v])).map_err(e)?.into_dyn()
    } else {
        Tensor::from_array((shape, vec![v as i32])).map_err(e)?.into_dyn()
    })
}
impl Parakeet {
    pub fn hear(&mut self, audio: Vec<f32>) -> Result<String, String> {
        let e = |e: ort::Error| e.to_string();
        let n = audio.len();
        let mut p = self
            .pre
            .run(ort::inputs![
                "waveforms" => Tensor::from_array(([1usize, n], audio)).map_err(e)?,
                "waveforms_lens" => Tensor::from_array(([1usize], vec![n as i64])).map_err(e)?,
            ])
            .map_err(e)?;
        let (features, lens) =
            (p.remove("features").ok_or("No features.")?, p.remove("features_lens").ok_or("No lengths.")?);
        drop(p);
        let r = self.enc.run(ort::inputs!["audio_signal" => features, "length" => lens]).map_err(e)?;
        let (int64, blank) = (self.int64, self.blank);
        let int = |v: i64, shape: Vec<usize>| int_tensor(int64, v, shape);
        let (shape, data) = r["outputs"].try_extract_tensor::<f32>().map_err(e)?;
        let (d, t_all) = (shape[1] as usize, shape[2] as usize);
        let len = t_all.min(r["encoded_lengths"].try_extract_tensor::<i64>().map_err(e)?.1[0].max(0) as usize);
        let size = |s: &[usize]| s.iter().product::<usize>();
        let mut s1 =
            Tensor::from_array((self.states[0].clone(), vec![0f32; size(&self.states[0])])).map_err(e)?.into_dyn();
        let mut s2 =
            Tensor::from_array((self.states[1].clone(), vec![0f32; size(&self.states[1])])).map_err(e)?.into_dyn();
        let (mut tokens, v) = (Vec::<usize>::new(), self.vocab.len());
        let (mut t, mut emitted) = (0, 0);
        while t < len {
            let frame: Vec<f32> = (0..d).map(|k| data[k * t_all + t]).collect();
            let target = int(tokens.last().copied().unwrap_or(blank) as i64, vec![1, 1])?;
            let one = int(1, vec![1])?;
            let mut o = self
                .dec
                .run(ort::inputs![
                    "encoder_outputs" => Tensor::from_array(([1usize, d, 1], frame)).map_err(e)?,
                    "targets" => target,
                    "target_length" => one,
                    "input_states_1" => &s1,
                    "input_states_2" => &s2,
                ])
                .map_err(e)?;
            let out = o["outputs"].try_extract_tensor::<f32>().map_err(e)?.1.to_vec();
            let (mut token, mut best) = (0, f32::NEG_INFINITY);
            for (i, x) in out.iter().enumerate().take(v) {
                if *x > best {
                    best = *x;
                    token = i;
                }
            }
            let (mut step, mut best) = (0, f32::NEG_INFINITY);
            for (i, x) in out.iter().enumerate().skip(v) {
                if *x > best {
                    best = *x;
                    step = i - v;
                }
            }
            if token != self.blank {
                s1 = o.remove("output_states_1").ok_or("No state.")?;
                s2 = o.remove("output_states_2").ok_or("No state.")?;
                tokens.push(token);
                emitted += 1;
            }
            if step > 0 {
                t += step;
                emitted = 0;
            } else if token == self.blank || emitted >= MAX_PER_STEP {
                t += 1;
                emitted = 0;
            }
        }
        let text: String = tokens.iter().map(|i| self.vocab.get(*i).cloned().flatten().unwrap_or_default()).collect();
        Ok(crate::base::js::trim(&crate::re!(r"<[^>]*>").replace_all(&text, "")).to_string())
    }
}

impl Part for Parakeet {
    fn run(&mut self, _head: &Value, data: Vec<f32>) -> Ran {
        let text = self.hear(data)?;
        Ok((json!({ "type": "text", "text": text, "language": "" }), Vec::new()))
    }
}
