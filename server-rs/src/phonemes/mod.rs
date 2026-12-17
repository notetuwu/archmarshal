// Stub: the functions of server/phonemes other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// A word's sounds guessed by the small model beside the dictionaries.
pub type Guess = Rc<dyn Fn(&str) -> Option<String>>;
pub struct Lexicon {
    pub british: bool,
    pub gold: std::collections::HashMap<String, Value>,
    pub silver: std::collections::HashMap<String, Value>,
}
pub fn load_guess(safetensors: &[u8], config: &Value) -> Res<Guess> {
    todo!()
}
pub fn lexicon(gold: Value, silver: Value, british: bool) -> Lexicon {
    todo!()
}
pub fn phonemize(text: &str, lex: &Lexicon, guess: &Guess, own_words: bool) -> String {
    todo!()
}
