// A type from an object: reads a pasted object (JSON, or a JavaScript object literal read leniently) and writes the
// type that describes it, in one of sixteen forms (LANGS). No React and nothing of the page in here: text in, text
// out, so it can be tried with a script. Three steps: read() makes values with their places, shapeOf() works out
// what each value is (lists merge their elements, a key missing in some is optional, mixed values become a union),
// and one writer per language turns the named shapes into code.
//
// The parts: options.ts (languages and options), read*.ts (reading), shape.ts (shapes), words.ts, taken.ts and
// name-all.ts (naming), write-shared.ts and one write-*.ts per language, convert.ts (all of it, step by step).

export { convert } from "./convert";
export { DEFAULTS, LANGS } from "./options";
export type { LangId, OptionKey, Options, Result } from "./options";
export { singular, wordsOf } from "./words";
