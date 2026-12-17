// Whisper's tokens into text, as transformers.js turns them (its _decode_asr without timestamps): the special tokens
// left out, a new piece where the language changes or a span of time closes, byte-level BPE decoded, spaces before
// punctuation cleaned up.
use serde_json::Value;
use std::collections::HashMap;

pub struct Tokens {
    vocab: Vec<String>,
    /// Added tokens by id: their text and whether they're special.
    added: HashMap<i64, (String, bool)>,
    bytes: HashMap<char, u8>,
}
pub const TIMESTAMP_BEGIN: i64 = 50364;

/// GPT-2's map of bytes to the characters that stand for them in its vocabulary.
fn byte_chars() -> HashMap<char, u8> {
    let mut bs: Vec<u32> = (b'!' as u32..=b'~' as u32).chain(0xA1..=0xAC).chain(0xAE..=0xFF).collect();
    let mut cs = bs.clone();
    let mut n = 0;
    for b in 0..256u32 {
        if !bs.contains(&b) {
            bs.push(b);
            cs.push(256 + n);
            n += 1;
        }
    }
    bs.iter().zip(cs).filter_map(|(b, c)| char::from_u32(c).map(|c| (c, *b as u8))).collect()
}

impl Tokens {
    pub fn read(json: &Value) -> Tokens {
        let mut vocab = Vec::new();
        if let Some(v) = json["model"]["vocab"].as_object() {
            vocab = vec![String::new(); v.len()];
            for (k, id) in v {
                let id = id.as_u64().unwrap_or(u64::MAX) as usize;
                if id >= vocab.len() {
                    vocab.resize(id + 1, String::new());
                }
                vocab[id] = k.clone();
            }
        }
        let added = json["added_tokens"]
            .as_array()
            .map(|a| {
                a.iter()
                    .map(|t| {
                        let content = t["content"].as_str().unwrap_or("").to_string();
                        (t["id"].as_i64().unwrap_or(-1), (content, t["special"].as_bool().unwrap_or(false)))
                    })
                    .collect()
            })
            .unwrap_or_default();
        Tokens { vocab, added, bytes: byte_chars() }
    }
    pub fn id(&self, text: &str) -> Option<i64> {
        self.added.iter().find(|(_, (t, _))| t == text).map(|(id, _)| *id)
    }
    fn special(&self, id: i64) -> Option<&str> {
        self.added.get(&id).filter(|(_, s)| *s).map(|(t, _)| t.as_str())
    }

    /// Ordinary tokens as text (ByteLevel's decoder, then clean_up_tokenization).
    pub fn decode(&self, ids: &[i64]) -> String {
        let mut bytes = Vec::new();
        let mut text = String::new();
        let flush = |bytes: &mut Vec<u8>, text: &mut String| {
            text.push_str(&String::from_utf8_lossy(bytes));
            bytes.clear();
        };
        for id in ids {
            if let Some((t, _)) = self.added.get(id) {
                flush(&mut bytes, &mut text);
                text.push_str(t);
                continue;
            }
            let t = self.vocab.get(*id as usize).map_or("<|endoftext|>", String::as_str);
            bytes.extend(t.chars().map(|c| self.bytes.get(&c).copied().unwrap_or(0)));
        }
        flush(&mut bytes, &mut text);
        clean_up(&text)
    }

    /// A transcript's tokens (with the ones it began with) as its text.
    pub fn text(&self, tokens: &[i64], languages: &[String]) -> String {
        let mut pieces: Vec<String> = Vec::new();
        let (mut current, mut last_language): (Vec<i64>, Option<String>) = (Vec::new(), None);
        let mut began: Option<f64> = None;
        for &t in tokens {
            if let Some(s) = self.special(t) {
                let code = s.strip_prefix("<|").and_then(|s| s.strip_suffix("|>")).unwrap_or("");
                if languages.iter().any(|l| l == code) {
                    if last_language.as_deref().is_some_and(|l| l != code) {
                        pieces.push(self.decode(&std::mem::take(&mut current)));
                        began = None;
                    }
                    last_language = Some(code.to_string());
                }
            } else if (TIMESTAMP_BEGIN..=TIMESTAMP_BEGIN + 1500).contains(&t) {
                let time = ((t - TIMESTAMP_BEGIN) as f64 * 0.02 * 100.0).round() / 100.0;
                match began {
                    None => began = Some(time),
                    Some(b) if b == time => {}
                    Some(_) => {
                        pieces.push(self.decode(&std::mem::take(&mut current)));
                        began = None;
                    }
                }
            } else {
                current.push(t);
            }
        }
        if !current.is_empty() {
            pieces.push(self.decode(&current));
        }
        pieces.concat()
    }
}

/// transformers.js's clean_up_tokenization.
fn clean_up(t: &str) -> String {
    let mut s = t.to_string();
    for (a, b) in [
        (" .", "."),
        (" ?", "?"),
        (" !", "!"),
        (" ,", ","),
        (" ' ", "'"),
        (" n't", "n't"),
        (" 'm", "'m"),
        (" 's", "'s"),
        (" 've", "'ve"),
        (" 're", "'re"),
    ] {
        s = s.replace(a, b);
    }
    s
}
