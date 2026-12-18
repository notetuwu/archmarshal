// The guess for a word no dictionary has: Misaki's fallback network, loaded from its files, with its answers kept.
//
// A BART with one layer each side, one attention head, 128 wide: letters in, phonemes out, one at a time. Small enough
// that plain loops take a millisecond or two a word, so it needs no engine.
use super::net::{Net, run};
use super::rules::Guess;
use crate::base::*;
use std::cell::RefCell;
use std::collections::HashMap;

/// The network from its files: model.safetensors and config.json (its letters and sounds).
pub fn load_guess(safetensors: &[u8], config: &Value) -> Res<Guess> {
    let n = u64::from_le_bytes(safetensors.get(..8).ok_or_else(|| fail!("No weights."))?.try_into().unwrap()) as usize;
    let head: Map<String, Value> =
        serde_json::from_slice(safetensors.get(8..8 + n).ok_or_else(|| fail!("No weights."))?)?;
    let mut w = HashMap::new();
    for (k, v) in &head {
        if k == "__metadata__" || v["dtype"] != "F32" {
            continue;
        }
        let (a, b) = (v["data_offsets"][0].as_u64().unwrap_or(0), v["data_offsets"][1].as_u64().unwrap_or(0));
        let bytes = safetensors.get(8 + n + a as usize..8 + n + b as usize).ok_or_else(|| fail!("{k} is cut off."))?;
        let floats = bytes.chunks_exact(4).map(|c| f32::from_le_bytes(c.try_into().unwrap())).collect::<Vec<_>>();
        w.insert(k.clone(), floats);
    }
    let int = |k: &str| config[k].as_u64().unwrap_or(0) as usize;
    let text = |k: &str| config[k].as_str().unwrap_or("").encode_utf16().collect::<Vec<u16>>();
    let net = Net {
        d: int("d_model"),
        ffn: int("encoder_ffn_dim"),
        w,
        letters: text("grapheme_chars"),
        sounds: text("phoneme_chars"),
        max_pos: int("max_position_embeddings"),
    };
    let cache: RefCell<HashMap<String, Option<String>>> = RefCell::default();
    Ok(Rc::new(move |word: &str| {
        if let Some(r) = cache.borrow().get(word) {
            return r.clone();
        }
        let r = run(&net, word).ok().flatten();
        let mut c = cache.borrow_mut();
        if c.len() > 2000 {
            c.clear();
        }
        c.insert(word.to_string(), r.clone());
        r
    }))
}
