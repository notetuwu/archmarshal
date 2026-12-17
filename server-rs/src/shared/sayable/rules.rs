// Every rule, in the order they are tried: the first that matches at a place says it.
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
use super::context::Rule;
use super::rules_amounts::amount_rules;
use super::rules_dates::date_rules;
use super::rules_money::money_rules;
use super::rules_numbers::number_rules;
use super::rules_text::text_rules;
use std::sync::LazyLock;

pub static RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
    let mut all = text_rules();
    all.extend(date_rules());
    all.extend(money_rules());
    all.extend(number_rules());
    all.extend(amount_rules());
    all
});
