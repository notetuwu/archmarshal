// Names voice input should know (Archmarshal, the models' names), put right where the model heard them wrong;
// part of voicetext.rs, which joins voice input's pieces of text.
use serde::{Deserialize, Serialize};

/// A name, and whether it's a model's (it fits before "model").
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct KnownName {
    pub word: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub model: Option<bool>,
}
/// What a word sounds like, roughly: its first letter and the consonants after it, with the usual confusions as one.
pub fn sound_of(s: &str) -> String {
    let _ = s;
    todo!()
}
pub fn correct_names(text: &str, names: &[KnownName]) -> String {
    let _ = (text, names);
    todo!()
}
