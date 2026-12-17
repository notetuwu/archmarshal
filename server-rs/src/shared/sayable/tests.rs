// Tests of text made sayable (tests/sayable.test.ts): numbers, dates, money and the rest as words, in English and
// German; where sentences end; which language a sentence is in; how long a written word lasts when said. And beyond
// it: about a thousand made-up sentences in each language, said as the TypeScript said them (tests_said.json.gz).
use super::*;
use crate::base::js;

const SAID: &[(&str, &str, &str)] = &[
    (
        "en",
        "Finance now shows October 2025: 28 transactions, with 3.150 € coming in and 1.964,55 € going out, leaving 1.185,45 € net.",
        "Finance now shows October twenty twenty-five: twenty-eight transactions, with three thousand one hundred fifty euros coming in and one thousand nine hundred sixty-four euros and fifty-five cents going out, leaving one thousand one hundred eighty-five euros and forty-five cents net.",
    ),
    (
        "en",
        "The second one is a Cafe Lindenblatt payment on October 29, 2025, for 37,97 euros, filed under Eating out.",
        "The second one is a Cafe Lindenblatt payment on October twenty-ninth, twenty twenty-five, for thirty-seven euros and ninety-seven cents, filed under Eating out.",
    ),
    (
        "en",
        "Three Steam mails about Warframe this year, and the newest is from 20 November: a purchase of 75 Platinum for 4,99 euros, paid with PayPal.",
        "Three Steam mails about Warframe this year, and the newest is from the twentieth of November: a purchase of seventy-five Platinum for four euros and ninety-nine cents, paid with PayPal.",
    ),
    ("en", "Housing was 46% of your spending.", "Housing was forty-six percent of your spending."),
    ("en", "It took 8.8 s.", "It took eight point eight seconds."),
    ("en", "Version 0.2.29.", "Version zero point two point twenty-nine."),
    ("en", "Call 030 1234567.", "Call zero three zero, one two three four five six seven."),
    ("en", "From 9:30 to 17:00.", "From nine thirty to five p.m."),
    ("en", "Q3 2025.", "Q three twenty twenty-five."),
    (
        "en",
        "12 GB of RAM, 128k context, 200 tokens/s.",
        "twelve gigabytes of RAM, one hundred twenty-eight thousand context, two hundred tokens per second.",
    ),
    (
        "en",
        "The file src/voice/speak.ts has 301 lines.",
        "The file speak dot T S in source voice has three hundred one lines.",
    ),
    ("en", "2026-12-13", "December thirteenth, twenty twenty-six"),
    ("en", "13.12.2026", "December thirteenth, twenty twenty-six"),
    ("en", "12/13/2026", "December thirteenth, twenty twenty-six"),
    ("en", "-24,99 €", "minus twenty-four euros and ninety-nine cents"),
    ("en", "+1.185,45 €", "plus one thousand one hundred eighty-five euros and forty-five cents"),
    ("en", "$1,234.56", "one thousand two hundred thirty-four dollars and fifty-six cents"),
    ("en", "1e6", "one times ten to the power of six"),
    ("en", "3×4", "three times four"),
    ("en", "#121", "number one hundred twenty-one"),
    ("en", "the 2nd one", "the second one"),
    ("en", "1.000.000", "one million"),
    ("en", "1,000,000", "one million"),
    ("en", "0,5 %", "zero point five percent"),
    ("en", "½", "one half"),
    (
        "en",
        "It costs €12.50 or £3, about 1 euro a day.",
        "It costs twelve euros and fifty cents or three pounds, about one euro a day.",
    ),
    ("en", "Revenue was €1.2M in 2024.", "Revenue was one point two million euros in twenty twenty-four."),
    (
        "en",
        "It is -3 °C and 25°F outside.",
        "It is minus three degrees Celsius and twenty-five degrees Fahrenheit outside.",
    ),
    ("en", "It took 1 s, then 250 ms.", "It took one second, then two hundred fifty milliseconds."),
    ("en", "Meet at 5pm or 11 a.m., not at 0:00.", "Meet at five p.m. or eleven a.m., not at midnight."),
    ("en", "At 9:05 and at 12:00.", "At nine oh five and at twelve o'clock."),
    ("en", "Open Mon–Fri, 3–5 GB each.", "Open Monday to Friday, three to five gigabytes each."),
    (
        "en",
        "We had 2025 visits from 2020 to 2024.",
        "We had two thousand twenty-five visits from twenty twenty to twenty twenty-four.",
    ),
    (
        "en",
        "Back in 1999, and since 2005, in the 1990s.",
        "Back in nineteen ninety-nine, and since two thousand five, in the nineteen nineties.",
    ),
    ("en", "The 2024/25 season.", "The twenty twenty-four to twenty-five season."),
    (
        "en",
        "Use v1.2 or version 2.10, not 192.168.0.1.",
        "Use version one point two or version two point ten, not one hundred ninety-two dot one hundred sixty-eight dot zero dot one.",
    ),
    (
        "en",
        "That's 1½ hours, ¾ of it, 3/5 done, 24/7.",
        "That's one and a half hours, three quarters of it, three of five done, twenty-four seven.",
    ),
    (
        "en",
        "If x > 5 and y = 2 + 3, then ~10 ± 2.",
        "If x greater than five and y equals two plus three, then about ten plus or minus two.",
    ),
    (
        "en",
        "A 1920x1080 screen, 3x faster.",
        "A one thousand nine hundred twenty by one thousand eighty screen, three times faster.",
    ),
    (
        "en",
        "R&D, e.g. this, i.e. that, etc. And more.",
        "R and D, for example this, that is that, et cetera. And more.",
    ),
    ("en", "Open package.json and README.md.", "Open package dot J S O N and README dot M D."),
    (
        "en",
        "Order 12345678 is the 21st, the 3rd and the 100th.",
        "Order one two three four five six seven eight is the twenty-first, the third and the one hundredth.",
    ),
    (
        "en",
        "2.5 kg, 0.75 l and 1.500 m.",
        "two point five kilograms, zero point seven five liters and one point five zero zero meters.",
    ),
    ("en", "Load 1.5 or 3,000 items.", "Load one point five or three thousand items."),
    ("en", "Load 1,5 or 3,000 items.", "Load one point five or three point zero zero zero items."),
    ("en", "Use 1.5e-3 here.", "Use one point five times ten to the power of minus three here."),
    ("en", "The 1st of May 2025.", "The first of May, twenty twenty-five."),
    ("en", "Phone: +49 30 1234567.", "Phone: plus four nine, three zero, one two three four five six seven."),
    (
        "de",
        "Im Oktober 2025 hast du 1.964,55 € ausgegeben und 3.150 € eingenommen.",
        "Im Oktober zweitausendfünfundzwanzig hast du eintausendneunhundertvierundsechzig Euro und fünfundfünfzig Cent ausgegeben und dreitausendeinhundertfünfzig Euro eingenommen.",
    ),
    (
        "de",
        "Am 3. Oktober um 9:30 Uhr hast du 37,97 € bezahlt.",
        "Am dritten Oktober um neun Uhr dreißig hast du siebenunddreißig Euro und siebenundneunzig Cent bezahlt.",
    ),
    ("de", "am 3. Oktober", "am dritten Oktober"),
    (
        "de",
        "Die Miete ist um 4,5 % gestiegen, 46 % deiner Ausgaben.",
        "Die Miete ist um vier Komma fünf Prozent gestiegen, sechsundvierzig Prozent deiner Ausgaben.",
    ),
    (
        "de",
        "Der Termin ist am 13.12.2026 von 9:30 bis 17:00 Uhr.",
        "Der Termin ist am dreizehnten Dezember zweitausendsechsundzwanzig von neun Uhr dreißig bis siebzehn Uhr.",
    ),
    (
        "de",
        "Ruf mich unter 030 1234567 an.",
        "Ruf mich unter null drei null, eins zwei drei vier fünf sechs sieben an.",
    ),
    (
        "de",
        "Das waren -24,99 € und dann +1.185,45 € netto.",
        "Das waren minus vierundzwanzig Euro und neunundneunzig Cent und dann plus eintausendeinhundertfünfundachtzig Euro und fünfundvierzig Cent netto.",
    ),
    (
        "de",
        "Es hat 8,8 s gedauert, z. B. mit 12 GB Speicher.",
        "Es hat acht Komma acht Sekunden gedauert, zum Beispiel mit zwölf Gigabyte Speicher.",
    ),
    (
        "de",
        "Das ist Version 0.2.29, Nr. 121 in der Liste.",
        "Das ist Version null Punkt zwei Punkt neunundzwanzig, Nummer einhunderteinundzwanzig in der Liste.",
    ),
    (
        "de",
        "Im Q3 2025 waren es 1.000.000 Zugriffe, ca. 200 Tokens/s.",
        "Im Q drei zweitausendfünfundzwanzig waren es eine Million Zugriffe, circa zweihundert Tokens pro Sekunde.",
    ),
    (
        "de",
        "Die Datei src/voice/speak.ts hat 301 Zeilen.",
        "Die Datei speak Punkt T S in source voice hat dreihundert eins Zeilen.",
    ),
    (
        "de",
        "Am 2026-12-13 waren es -3 °C, also nur ½ so warm.",
        "Am dreizehnten Dezember zweitausendsechsundzwanzig waren es minus drei Grad Celsius, also nur halb so warm.",
    ),
    (
        "de",
        "Das 2. Angebot kostet 75 € pro Monat und gilt bis 2024/25.",
        "Das zweite Angebot kostet fünfundsiebzig Euro pro Monat und gilt bis zweitausendvierundzwanzig fünfundzwanzig.",
    ),
    (
        "de",
        "Geöffnet Mo–So, ca. 1,2 Mio. € usw.",
        "Geöffnet Montag bis Sonntag, circa eins Komma zwei Millionen Euro und so weiter.",
    ),
    (
        "de",
        "Es ist 9.30 Uhr, seit 1999 und im Jahr 2001.",
        "Es ist neun Uhr dreißig, seit neunzehnhundertneunundneunzig und im Jahr zweitausend eins.",
    ),
    (
        "de",
        "Es waren 301.000 und 1.001 und 101 Leute.",
        "Es waren dreihunderteintausend und eintausend eins und einhundert eins Leute.",
    ),
    (
        "de",
        "Das dauert 1 Sekunde, 1 s oder 1 Tag, 1 GB.",
        "Das dauert eine Sekunde, eine Sekunde oder ein Tag, ein Gigabyte.",
    ),
    (
        "de",
        "Bezahlt wurden 1 € und 0,50 € und 2.500 Euro.",
        "Bezahlt wurden ein Euro und fünfzig Cent und zweitausendfünfhundert Euro.",
    ),
    (
        "de",
        "Es sind 2,500 kg und 3.150 Leute.",
        "Es sind zwei Komma fünf null null Kilogramm und dreitausendeinhundertfünfzig Leute.",
    ),
    (
        "de",
        "Der 21. Juni 2025 war der 1. Tag.",
        "Der einundzwanzigste Juni zweitausendfünfundzwanzig war der erste Tag.",
    ),
    ("de", "Termin: 3.10. um 17 Uhr.", "Termin: dritter Oktober um siebzehn Uhr."),
    (
        "de",
        "Die 1990er und 2024-2025.",
        "Die neunzehnhundertneunziger und zweitausendvierundzwanzig bis zweitausendfünfundzwanzig.",
    ),
    ("de", "Das ist 3×4 und 1e6, d. h. viel.", "Das ist drei mal vier und eins mal zehn hoch sechs, das heißt viel."),
    ("de", "Am 1. Mai, vom 3. bis 5. Juni.", "Am ersten Mai, vom dritten bis fünften Juni."),
    (
        "de",
        "Ihre Bestellung kommt am 15.12. und kostet 1.299,- €.",
        "Ihre Bestellung kommt am fünfzehnten Dezember und kostet eintausendzweihundertneunundneunzig Euro.",
    ),
    ("en", "Use TypeScript 5.4. See figure 3.1.", "Use TypeScript five point four. See figure three point one."),
    ("en", "The ratio is 3:1, the score 2:0.", "The ratio is three to one, the score two to zero."),
    ("en", "See C:\\Users\\me\\notes.txt.", "See notes dot T X T in C Users me."),
    (
        "en",
        "COVID-19 and GPT-4 on Windows 11 with an x86 mp3.",
        "COVID-nineteen and GPT-four on Windows eleven with an x86 mp3.",
    ),
    ("en", "Hello there. This has no numbers at all!", "Hello there. This has no numbers at all!"),
    ("en", "Look at and/or the Q&A on example.com.", "Look at and/or the Q and A on example.com."),
    ("de", "Grüße aus München, bis morgen.", "Grüße aus München, bis morgen."),
];

#[test]
fn written_to_said() {
    let mut wrong = vec![];
    for (lang, written, want) in SAID {
        let got = sayable(written, Lang::parse(lang).unwrap());
        if got != *want {
            wrong.push(format!("{lang}: {written}\n  got  {got}\n  want {want}"));
        }
    }
    assert!(wrong.is_empty(), "{} wrong:\n{}", wrong.len(), wrong.join("\n"));
}

/// The page's split into sentences (src/voice/speak/sentences.ts), for what SENTENCE_END is for.
fn sentences(text: &str) -> Vec<String> {
    let text = text.replace('\r', "");
    let (mut parts, mut at) = (vec![], 0);
    for m in sentence_end().find_iter(&text) {
        parts.push(&text[at..m.start()]);
        at = m.end();
    }
    parts.push(&text[at..]);
    let (mut out, mut held) = (vec![], String::new());
    for p in parts {
        let s = if held.is_empty() { p.trim().to_string() } else { format!("{held} {p}").trim().to_string() };
        held.clear();
        if s.is_empty() {
            continue;
        }
        if js::len(&s) < 24 && !s.contains('\n') {
            held = s;
            continue;
        }
        out.push(s);
    }
    if !held.is_empty() {
        out.push(held);
    }
    out
}

#[test]
fn where_a_sentence_ends() {
    let cases: &[(&str, &[&str])] = &[
        (
            "Du hast 1.964,55 € ausgegeben. Das ist viel mehr als letzten Monat.",
            &["Du hast 1.964,55 € ausgegeben.", "Das ist viel mehr als letzten Monat."],
        ),
        (
            "Das war am 3. Oktober um neun Uhr. Danach kam nichts mehr dazu, gar nichts.",
            &["Das war am 3. Oktober um neun Uhr.", "Danach kam nichts mehr dazu, gar nichts."],
        ),
        (
            "Nimm lieber das 2. Angebot von heute. Es ist günstiger als das erste.",
            &["Nimm lieber das 2. Angebot von heute.", "Es ist günstiger als das erste."],
        ),
        (
            "Das Treffen ist um 9.30 Uhr mit v0.2.29 dabei. Bitte sei pünktlich da.",
            &["Das Treffen ist um 9.30 Uhr mit v0.2.29 dabei.", "Bitte sei pünktlich da."],
        ),
        (
            "Take one of them, e.g. The first one in the list. Then go on with it.",
            &["Take one of them, e.g. The first one in the list.", "Then go on with it."],
        ),
        (
            "Nimm einen davon, z. B. Den ersten in der Liste. Dann geht es weiter.",
            &["Nimm einen davon, z. B. Den ersten in der Liste.", "Dann geht es weiter."],
        ),
        (
            "The whole file has 301 lines. The next one has far fewer lines.",
            &["The whole file has 301 lines.", "The next one has far fewer lines."],
        ),
    ];
    for (text, want) in cases {
        assert_eq!(sentences(text), *want, "{text}");
    }
    let text = "Am 3. Oktober ging es los. Dann kam der 5. November.";
    let ends: Vec<usize> = sentence_ends().find_iter(text).map(|m| js::len(&text[..m.start()])).collect();
    assert_eq!(ends, [26]);
    // (The page's pacing, mdPieces and Pace, is the page's own: not on the server.)
}

#[test]
fn which_language() {
    assert_eq!(language_of("Das waren die Ausgaben im Oktober.", None), Lang::De);
    assert_eq!(language_of("1.964,55 € netto.", Some(Lang::De)), Lang::De);
    assert_eq!(language_of("Net: 1.185,45 €.", Some(Lang::En)), Lang::En);
    assert_eq!(language_of("This is what you spent in October and November.", Some(Lang::De)), Lang::En);
    assert_eq!(language_of("Das waren -24,99 € und dann +1.185,45 € netto.", Some(Lang::En)), Lang::De);
}

#[test]
fn how_long_a_written_word_lasts() {
    let money = "one thousand nine hundred sixty-four euros and fifty-five cents";
    assert_eq!(spoken_length("1.964,55 €", Lang::En), money.len());
    let t = "Out: 1.964,55 € today.";
    let today = js::len(&t[..t.find(" today").unwrap()]);
    assert!(written_at(t, Lang::En, spoken_length(t, Lang::En) / 2) < today);
    let past = written_at(t, Lang::En, spoken_length("Out: 1.964,55 € ", Lang::En) + 1);
    assert!(past >= today + 1);
}

/// Made-up sentences said by the TypeScript: [lang, text, said, its language, its language with the other one
/// around, spoken length, written at half of it]. Made by a scratch script with a seeded random mix of numbers,
/// money, dates, times, units, versions, phone numbers, paths and abbreviations among plain words.
#[test]
fn as_the_typescript_said_them() {
    use std::io::Read;
    let mut json = String::new();
    flate2::read::GzDecoder::new(&include_bytes!("tests_said.json.gz")[..]).read_to_string(&mut json).unwrap();
    let all: Vec<(String, String, String, String, String, usize, usize)> = serde_json::from_str(&json).unwrap();
    let mut wrong = vec![];
    for (lang, text, said, of, of_other, len, at) in &all {
        let l = Lang::parse(lang).unwrap();
        let other = if l.is_de() { Lang::En } else { Lang::De };
        let got = (
            sayable(text, l),
            language_of(text, None).as_str(),
            language_of(text, Some(other)).as_str(),
            spoken_length(text, l),
            written_at(text, l, len / 2),
        );
        if got != (said.clone(), of.as_str(), of_other.as_str(), *len, *at) {
            wrong.push(format!("{lang}: {text}\n  got  {got:?}\n  want {:?}", (said, of, of_other, len, at)));
        }
    }
    assert!(wrong.is_empty(), "{} of {} wrong:\n{}", wrong.len(), all.len(), wrong.join("\n"));
}
