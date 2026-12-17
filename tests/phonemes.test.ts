// Kokoro's phonemes (server/phonemes.ts), with a few words of Misaki's dictionaries written here (the real ones are a
// download), and the first sentence said in two (src/voice/speak.ts). With KOKORO_DIR set to a downloaded
// data/voice/kokoro, also the real dictionaries and the network on the app's words.
// Run: npx tsx tests/phonemes.test.ts
import fs from "node:fs";
import path from "node:path";
import { lexicon, loadGuess, phonemize, type Dict } from "../server/phonemes";
import { firstCut } from "../src/voice/speak";

let failed = 0;
const same = (name: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    failed++;
    console.log(`WRONG ${name}:\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
  }
};

const gold: Dict = {
  the: "ðə",
  to: "tˈuː",
  a: "ɐ",
  an: "ɐn",
  am: "ˈam",
  used: { DEFAULT: "jˈuːzd", VBD: "jˈuːst" },
  apple: "ˈapᵊl",
  end: "ˈɛnd",
  test: "tˈɛst",
  run: "ɹˈʌn",
  file: "fˈIl",
  mail: "mˈAl",
  well: "wˈɛl",
  known: "nˈQn",
  it: "ɪt",
  I: "ˈI",
  hello: "həlˈQ",
  G: "ʤˈiː",
  P: "pˈiː",
  U: "jˈuː",
  M: "ˈɛm",
  N: "ˈɛn",
  read: "ɹˈɛd",
  me: "mˈiː",
  marshal: "mˈɑːʃᵊl",
  wait: "wˈAt",
  at: "at",
};
const lex = lexicon(gold, {}, true),
  none = () => null;
const ps = (t: string) => phonemize(t, lex, none);
same("words and a stop", ps("Hello, the end."), "həlˈQ, ði ˈɛnd.");
same("the before a consonant", ps("the test"), "ðə tˈɛst");
same("to before a vowel and a consonant", ps("to it, to run"), "tʊ ɪt, tə ɹˈʌn");
same("an article", ps("an apple"), "ɐn ˈapᵊl");
same("I", ps("I run."), "ˌI ɹˈʌn.");
same("used to", ps("I used to run"), "ˌI jˈuːst tə ɹˈʌn");
same("plural, past and -ing made from the stem", ps("tests mails waited running"), "tˈɛsts mˈAlz wˈAtɪd ɹˈʌnɪŋ");
same("letters spelled", ps("GPU"), "ʤˌiːpˌiːjˈuː");
same("p.m. spelled, its stop kept", ps("at p.m."), "at pˌiːˈɛm.");
same("a word in pieces", ps("well-known"), "wˌɛl nˈQn");
same("the app's own words", ps("Qwen in Lindau"), "kwˈɛn ɪn lˈɪndW");
same("an own word made plural", ps("Qwens"), "kwˈɛnz");
same("an own word as other words", ps("README"), "ɹˈɛd mˈiː");
same(
  "an unknown word goes to the guess",
  phonemize("Zorbl", lex, (w) => (w === "Zorbl" ? "zˈɔːbᵊl" : null)),
  "zˈɔːbᵊl",
);
same("nothing guessed: nothing said", ps("Zorbl test"), "tˈɛst");

// The first sentence in two, where it pauses anyway.
same("a short one stays whole", firstCut("Of course, sir."), ["Of course, sir."]);
const long =
  "I've looked through the three projects in the folder this morning, and Finance has two open changes while Quartermaster's build failed at nine.";
same("a long one cut at its last comma before the 110th letter", firstCut(long), [
  "I've looked through the three projects in the folder this morning,",
  "and Finance has two open changes while Quartermaster's build failed at nine.",
]);
same("no comma: whole", firstCut("x".repeat(150)), ["x".repeat(150)]);

const dir = process.env.KOKORO_DIR;
if (dir) {
  const read = (f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  const gb = lexicon(read("misaki/gb_gold.json"), read("misaki/gb_silver.json"), true);
  const guess = loadGuess(fs.readFileSync(path.join(dir, "guess/gb.safetensors")), read("guess/gb.json"));
  same(
    "British, the app's words",
    phonemize("Archmarshal opened Finance and Strata.", gb, guess),
    "ˌɑːʧmˈɑːʃᵊl ˈQpᵊnd fˈInans and stɹˈɑːtə.",
  );
  same(
    "British, a year and p.m.",
    phonemize("At five p.m. in twenty twenty-five.", gb, guess),
    "ˌat fˈIv pˌiːˈɛm ɪn twˈɛnti twˈɛnti fˌIv.",
  );
  same("the network guesses a name", guess("Hetzner"), "hˈɛtsnə");
}

console.log(failed ? `${failed} wrong.` : "phonemes: all right");
process.exit(failed ? 1 : 0);
