// The settings of voice input and reading aloud a chat may read and change.
use super::types::*;

/// Supertonic's ten voices, for both reading voices.
const SUPERTONIC: &[(&str, &str)] = &[
    ("F1", "Female voice 1"),
    ("F2", "Female voice 2"),
    ("F3", "Female voice 3"),
    ("F4", "Female voice 4"),
    ("F5", "Female voice 5"),
    ("M1", "Male voice 1"),
    ("M2", "Male voice 2"),
    ("M3", "Male voice 3"),
    ("M4", "Male voice 4"),
    ("M5", "Male voice 5"),
];

pub(super) fn voice() -> Vec<SettingDef> {
    vec![
        SettingDef {
            id: "voice.input",
            title: "Voice input model in use",
            place: "Voice → Voice input",
            index: "Voice input",
            at: SettingWhere::Route,
            kind: SettingKind::Choice,
            choices: words(&[
                ("whisper", "Whisper (base)"),
                ("parakeet", "Parakeet"),
                ("ultra", "Parakeet Ultra"),
            ]),
            risk: Risk::Archmarshal,
            about: "Which downloaded model turns speech into text.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "voice.whisper",
            title: "Whisper (base), for voice input",
            place: "Voice → Voice input",
            index: "Voice input",
            at: SettingWhere::Route,
            kind: SettingKind::Installed,
            risk: Risk::Computer,
            about: "OpenAI's Whisper, the small one: a download from huggingface.co into Archmarshal's data folder (the voice engine comes along with the first model).".into(),
            ..Default::default()
        },
        SettingDef {
            id: "voice.parakeet",
            title: "Parakeet, for voice input",
            place: "Voice → Voice input",
            index: "Voice input",
            at: SettingWhere::Route,
            kind: SettingKind::Installed,
            risk: Risk::Computer,
            about: "NVIDIA's Parakeet TDT 0.6B: fewer mistakes than Whisper, with punctuation. A download from huggingface.co into Archmarshal's data folder.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "voice.ultra",
            title: "Parakeet Ultra, for voice input",
            place: "Voice → Voice input",
            index: "Voice input",
            at: SettingWhere::Route,
            kind: SettingKind::Installed,
            risk: Risk::Computer,
            about: "Parakeet trained further by Moondream: the same size and speed, fewer mistakes, most of all in German and accented English (the recommended one). A download from huggingface.co into Archmarshal's data folder.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "speech.voices",
            title: "Supertonic, for reading aloud",
            place: "Voice → Reading aloud",
            index: "Reading aloud",
            at: SettingWhere::Route,
            kind: SettingKind::Installed,
            risk: Risk::Computer,
            about: "Supertone's Supertonic 3, ten voices that read answers aloud in 31 languages, German among them: a download from huggingface.co into Archmarshal's data folder.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "speech.kokoro",
            title: "Kokoro, for reading aloud",
            place: "Voice → Reading aloud",
            index: "Reading aloud",
            at: SettingWhere::Route,
            kind: SettingKind::Installed,
            risk: Risk::Computer,
            about: "Kokoro, the more natural voice, English only, with British and American voices (George, a calm British man, reads English once it's here): a download from huggingface.co and github.com into Archmarshal's data folder.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "speech.voice",
            title: "Reading voice for English",
            place: "Voice → Reading aloud",
            index: "Reading voice and speed",
            at: SettingWhere::Route,
            kind: SettingKind::Choice,
            choices: words(&[&[
                    ("bm_george", "George (Kokoro, British, male)"),
                    ("bm_fable", "Fable (Kokoro, British, male)"),
                    ("bm_lewis", "Lewis (Kokoro, British, male)"),
                    ("bm_daniel", "Daniel (Kokoro, British, male)"),
                    ("bf_emma", "Emma (Kokoro, British, female)"),
                    ("bf_isabella", "Isabella (Kokoro, British, female)"),
                    ("bf_alice", "Alice (Kokoro, British, female)"),
                    ("bf_lily", "Lily (Kokoro, British, female)"),
                    ("af_heart", "Heart (Kokoro, American, female)"),
                    ("af_bella", "Bella (Kokoro, American, female)"),
                    ("af_nicole", "Nicole (Kokoro, American, female)"),
                    ("af_aoede", "Aoede (Kokoro, American, female)"),
                    ("af_kore", "Kore (Kokoro, American, female)"),
                    ("af_sarah", "Sarah (Kokoro, American, female)"),
                    ("am_michael", "Michael (Kokoro, American, male)"),
                    ("am_fenrir", "Fenrir (Kokoro, American, male)"),
                    ("am_puck", "Puck (Kokoro, American, male)"),
                ][..], SUPERTONIC].concat()),
            risk: Risk::Archmarshal,
            about: "The voice English sentences are read in (a Kokoro one needs Kokoro downloaded).".into(),
            ..Default::default()
        },
        SettingDef {
            id: "speech.voiceDe",
            title: "Reading voice for German",
            place: "Voice → Reading aloud",
            index: "Reading voice and speed",
            at: SettingWhere::Route,
            kind: SettingKind::Choice,
            choices: words(SUPERTONIC),
            risk: Risk::Archmarshal,
            about: "The voice German sentences are read in: one of Supertonic's (Kokoro has no German).".into(),
            ..Default::default()
        },
        SettingDef {
            id: "speech.rate",
            title: "Reading speed",
            place: "Voice → Reading aloud",
            index: "Reading voice and speed",
            at: SettingWhere::Route,
            kind: SettingKind::Choice,
            choices: numbers(&[
                (0.85, "Slower"),
                (1.0, "Normal"),
                (1.2, "Faster"),
                (1.4, "Fast"),
            ]),
            risk: Risk::Archmarshal,
            about: "How fast answers are read.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "speech.auto",
            title: "Read answers aloud by themselves",
            place: "Voice → Reading aloud",
            index: "Read answers aloud by themselves",
            at: SettingWhere::Route,
            kind: SettingKind::Bool,
            risk: Risk::Archmarshal,
            about: "On: every answer is read aloud as it comes.".into(),
            ..Default::default()
        },
    ]
}
