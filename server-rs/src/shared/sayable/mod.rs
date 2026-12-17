// Text made sayable: numbers, dates, times, money, units, versions, phone numbers, paths and abbreviations written out
// as the words a person would say, in English or German. The voice (server/speech/, Supertonic) reads the letters
// it's given and has no such step of its own. Each sentence goes through `sayable` just before it is said; the page
// uses `spoken` to know how long each written word lasts when said, and `language_of` and `SENTENCE_END` are shared
// by both sides. (The rules for telling German-style from English-style numbers, and years from counts, are in
// rules.rs.)
mod lang;
mod scan;
pub use lang::{Lang, language_of, sentence_end, sentence_ends};
pub use scan::{Said, sayable, spoken, spoken_length, written_at};
