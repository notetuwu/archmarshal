// Text made sayable: numbers, dates, times, money, units, versions, phone numbers, paths and abbreviations written out
// as the words a person would say, in English or German. The voice (server/speech/, Supertonic) reads the letters
// it's given and has no such step of its own: "1.964,55 €" came out as "1.64 SB55", "9:30" as "930". Each sentence
// goes through `sayable` just before it is said; the page uses `spoken` to know how long each written word lasts
// when said (src/voice/pace/), and `languageOf` and `SENTENCE_END` are shared by both sides.
//
// Telling German-style from English-style numbers ("1.000" is a thousand or one point zero):
//   - both a dot and a comma: the last one is the decimal mark ("1.964,55", "1,234.56");
//   - one mark, more than once, in groups of three: thousands ("1.000.000", "1,000,000");
//   - one mark once, not followed by exactly three digits: decimal ("8.8", "37,97", "0,5");
//   - one mark once with three digits after ("3.150", "2,500"): thousands when the number is money, or when the
//     sentence's numbers are written that way (its other numbers vote: "1.964,55" is German, "1,234.56" English,
//     "4,99" German, "8.8" English; no votes: the sentence's language); else a decimal. A leading "0" ("0.125") or
//     more than three digits before it ("1234.567") is always a decimal.
//   Where it can be wrong: "1.500" alone in an English sentence with no other number and no currency is read 1.5,
//   "2,500" alone in a German one 2.5.
// Years against counts: four digits from 1000 to 2099, without marks, read as a year ("twenty twenty-five",
// "zweitausendfünfundzwanzig") after a month, a date, Q1–Q4, H1/H2, FY, a season, a dash or slash to another year,
// or words like in/since/until/during/im/seit/Jahr; after from/to/of/by/between/von/bis/ab/vor/nach only from 1900
// to 2099 and when no noun follows. Else a count. Wrong for "in 2000 files" (said as a year).
// When unsure, the digits are said: nothing is dropped.
//
// The parts: lang.ts (language, sentence ends), numbers.ts and parse.ts (numbers as words), dates-money.ts, units.ts
// and text-words.ts (word tables), context.ts (what the rules share), rules-*.ts (the rules, gathered in rules.ts),
// scan.ts (the pass over a sentence).
export { languageOf, SENTENCE_END, SENTENCE_ENDS, type Lang } from "./lang";
export { sayable, spoken, spokenLength, writtenAt, type Said } from "./scan";
