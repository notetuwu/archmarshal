// Text made sayable: numbers, dates, times, money, units, versions, phone numbers, paths and abbreviations written out
// as the words a person would say, in English or German. The voice (server/speech/, Supertonic) reads the letters
// it's given and has no such step of its own. Each sentence goes through `sayable` just before it is said; the page
// uses `spoken` to know how long each written word lasts when said, and `language_of` and `SENTENCE_END` are shared
// by both sides. (The rules for telling German-style from English-style numbers, and years from counts, are in
// rules.rs.)
//
// The parts: lang.rs (language, sentence ends), numbers.rs and parse.rs (numbers as words), dates_money.rs, units.rs
// and text_words.rs (word tables), context.rs and said.rs (what the rules share), rules_*.rs (the rules, gathered in
// rules.rs), scan.rs (the pass over a sentence).
mod context;
mod dates_money;
mod lang;
mod numbers;
mod parse;
mod rules;
mod rules_amounts;
mod rules_dates;
mod rules_money;
mod rules_numbers;
mod rules_text;
mod said;
mod scan;
mod text_words;
mod units;
pub use lang::{Lang, language_of, sentence_end, sentence_ends};
pub use scan::{Said, sayable, spoken, spoken_length, written_at};

#[cfg(test)]
mod tests;
