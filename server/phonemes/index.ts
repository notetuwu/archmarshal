// English text as the sounds Kokoro is given (server/kokoro/): Kokoro reads phonemes, not letters.
//
// This is a port to TypeScript of the English part of Misaki, the phonemiser Kokoro was trained with (hexgrad/misaki,
// Apache-2.0, en.py): each word is looked up in its dictionaries, "gold" then "silver", British or American by the
// voice's accent (with -s, -ed and -ing made from a word that is in them); a word that isn't there is guessed by
// Misaki's own fallback, a very small network trained on those dictionaries (PeterReid/graphemes_to_phonemes_en_gb and
// _us, Apache-2.0, a BART of 750 000 weights, run here by hand: below). The dictionaries and the network are
// downloads, with the voice (into data/voice/kokoro/); nothing of eSpeak is used.
//
// Where it differs from Misaki: it has no grammar model (spaCy), so a word spelled the same for two meanings ("read",
// "live") is said its usual way, and "a", "the", "to", "in" are told apart by what follows. Numbers never reach it:
// shared/sayable/ has made them words before. Words of the app's own that the dictionaries lack or get wrong are in
// OWN_WORDS.
export { OWN_WORDS } from "./own-words";
export type { Dict, Guess, Lexicon } from "./rules";
export { lexicon } from "./rules";
export { phonemize } from "./phonemize";
export { loadGuess } from "./guess";
