// The languages the page can be shown in (src/i18n): each one's code and its name in itself, as the picker in
// Settings → Language lists them. Shared, so the table of settings a chat may change (shared/own_settings) offers
// the same ones. English is the source: every other language falls back to it, key by key.

pub struct Language {
    pub code: &'static str,
    pub name: &'static str,
}
const ALL: &[Language] = &[
    Language { code: "en", name: "English" },
    Language { code: "de", name: "Deutsch" },
    Language { code: "es", name: "Español" },
    Language { code: "fr", name: "Français" },
    Language { code: "it", name: "Italiano" },
    Language { code: "pt-BR", name: "Português (Brasil)" },
    Language { code: "nl", name: "Nederlands" },
    Language { code: "pl", name: "Polski" },
    Language { code: "ja", name: "日本語" },
    Language { code: "zh-CN", name: "简体中文" },
];
/// The ones whose texts are translated: only these are offered and followed. The others are listed above for when
/// their files (src/i18n/locales/<code>/) are filled in; add a code here then.
const READY: &[&str] = &["en"];

/// The languages offered, in ALL's order.
pub fn languages() -> impl Iterator<Item = &'static Language> {
    ALL.iter().filter(|l| READY.contains(&l.code))
}
pub fn language_codes() -> Vec<&'static str> {
    languages().map(|l| l.code).collect()
}
pub fn is_language(v: &serde_json::Value) -> bool {
    v.as_str().is_some_and(|s| languages().any(|l| l.code == s))
}

/// The language of ours closest to what the browser asks for (`navigator.languages`): "de-AT" gives "de", "pt" and
/// "pt-PT" give "pt-BR", "zh", "zh-SG" and "zh-Hans" give "zh-CN"; none of ours gives English.
pub fn best_language(asked: &[&str]) -> &'static str {
    let codes = language_codes();
    for a in asked {
        let tag = a.to_lowercase();
        let base = tag.split('-').next().unwrap_or("");
        if let Some(c) = codes.iter().find(|c| c.to_lowercase() == tag) {
            return c;
        }
        if base == "zh" {
            if !re!(r"-(tw|hk|mo|hant)\b").is_match(&tag) {
                return "zh-CN";
            }
            continue;
        }
        if let Some(c) = codes.iter().find(|c| c.to_lowercase().split('-').next() == Some(base)) {
            return c;
        }
    }
    "en"
}
