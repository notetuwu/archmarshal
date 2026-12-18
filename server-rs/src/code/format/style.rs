// How a folder wants its files formatted, for Biome: its own biome.json counts as it is; else what its Prettier
// settings (.prettierrc in the forms that aren't code, package.json's "prettier") and .editorconfig say about width,
// tabs, quotes, semicolons and trailing commas, turned into Biome's options (nothing is written into the folder).
use super::editorconfig::editorconfig;
use crate::base::*;
use crate::code::editor::find::is_file;
use std::path::Path;

/// Prettier's settings that Biome has too (None: not said). Prettier's own defaults stand for what isn't said.
#[derive(Debug, Default, PartialEq)]
pub struct Style {
    pub print_width: Option<i64>,
    pub tab_width: Option<i64>,
    pub use_tabs: Option<bool>,
    pub semi: Option<bool>,
    pub single_quote: Option<bool>,
    pub jsx_single_quote: Option<bool>,
    pub trailing_comma: Option<String>,
    pub bracket_spacing: Option<bool>,
    pub bracket_same_line: Option<bool>,
    pub arrow_parens: Option<String>,
    pub quote_props: Option<String>,
    pub end_of_line: Option<String>,
    pub prose_wrap: Option<String>,
    pub single_attribute_per_line: Option<bool>,
    pub html_whitespace: Option<String>,
    pub vue_indent: Option<bool>,
}
impl Style {
    /// Takes in Prettier's options (from a .prettierrc); what's there wins over what was.
    pub fn take(&mut self, o: &Map<String, Value>) {
        let num = |k: &str| o.get(k).and_then(Value::as_i64).filter(|n| *n > 0);
        let yes = |k: &str| o.get(k).and_then(Value::as_bool);
        let word = |k: &str| o.get(k).and_then(Value::as_str).map(str::to_string);
        macro_rules! set {
            ($f:ident, $v:expr) => {
                if let Some(v) = $v {
                    self.$f = Some(v);
                }
            };
        }
        set!(print_width, num("printWidth"));
        set!(tab_width, num("tabWidth"));
        set!(use_tabs, yes("useTabs"));
        set!(semi, yes("semi"));
        set!(single_quote, yes("singleQuote"));
        set!(jsx_single_quote, yes("jsxSingleQuote"));
        set!(trailing_comma, word("trailingComma"));
        set!(bracket_spacing, yes("bracketSpacing"));
        set!(bracket_same_line, yes("bracketSameLine").or(yes("jsxBracketSameLine")));
        set!(arrow_parens, word("arrowParens"));
        set!(quote_props, word("quoteProps"));
        set!(end_of_line, word("endOfLine"));
        set!(prose_wrap, word("proseWrap"));
        set!(single_attribute_per_line, yes("singleAttributePerLine"));
        set!(html_whitespace, word("htmlWhitespaceSensitivity"));
        set!(vue_indent, yes("vueIndentScriptAndStyle"));
    }
    /// Biome's command-line options for it (the formatters that are off by itself, HTML's and YAML's, go on).
    pub fn flags(&self) -> Vec<String> {
        let mut f = vec![];
        let mut add = |k: &str, v: String| f.push(format!("--{k}={v}"));
        add("indent-style", if self.use_tabs == Some(true) { "tab" } else { "space" }.into());
        add("indent-width", self.tab_width.unwrap_or(2).clamp(1, 24).to_string());
        if let Some(w) = self.print_width {
            add("line-width", w.clamp(1, 320).to_string());
        }
        if self.semi == Some(false) {
            add("semicolons", "as-needed".into());
        }
        if self.single_quote == Some(true) {
            add("javascript-formatter-quote-style", "single".into());
            add("css-formatter-quote-style", "single".into());
        }
        if self.jsx_single_quote == Some(true) {
            add("jsx-quote-style", "single".into());
        }
        if let Some(t) = self.trailing_comma.as_deref().filter(|t| ["all", "es5", "none"].contains(t)) {
            add("trailing-commas", t.into());
        }
        if let Some(b) = self.bracket_spacing {
            add("bracket-spacing", b.to_string());
        }
        if let Some(b) = self.bracket_same_line {
            add("bracket-same-line", b.to_string());
        }
        if let Some(a) = self.arrow_parens.as_deref() {
            add("arrow-parentheses", if a == "avoid" { "as-needed" } else { "always" }.into());
        }
        if let Some(q) = self.quote_props.as_deref() {
            add("quote-properties", if q == "preserve" { "preserve" } else { "as-needed" }.into());
        }
        if let Some(e) = self.end_of_line.as_deref().filter(|e| ["lf", "crlf", "cr", "auto"].contains(e)) {
            add("line-ending", e.into());
        }
        if let Some(p) = self.prose_wrap.as_deref().filter(|p| ["always", "never", "preserve"].contains(p)) {
            add("md-formatter-prose-wrap", p.into());
        }
        if self.single_attribute_per_line == Some(true) {
            add("attribute-position", "multiline".into());
        }
        if let Some(w) = self.html_whitespace.as_deref().filter(|w| ["css", "strict", "ignore"].contains(w)) {
            add("html-formatter-whitespace-sensitivity", w.into());
        }
        if let Some(v) = self.vue_indent {
            add("html-formatter-indent-script-and-style", v.to_string());
        }
        for on in ["html", "yaml", "md"] {
            add(&format!("{on}-formatter-enabled"), "true".into());
        }
        add("use-editorconfig", "false".into());
        f
    }
}

/// The folder's own biome.json (or .jsonc), when there's one in the file's folder or above it, as Biome finds it.
pub fn biome_config(dir: &Path) -> Option<std::path::PathBuf> {
    dir.ancestors()
        .flat_map(|d| ["biome.json", "biome.jsonc", ".biome.json", ".biome.jsonc"].map(|n| d.join(n)))
        .find(|p| is_file(p))
}
/// The options for a file in `dir`: none when the folder has a biome.json (Biome reads it itself); else Prettier's
/// settings over .editorconfig's.
pub fn options_for(dir: &Path, file: &Path) -> Vec<String> {
    if biome_config(dir).is_some() {
        return vec![];
    }
    let mut s = editorconfig(file);
    if let Some(o) = prettierrc(dir) {
        s.take(&o);
    }
    s.flags()
}
/// The nearest Prettier settings, as Prettier looks for them (only those written as data, not as code).
pub fn prettierrc(dir: &Path) -> Option<Map<String, Value>> {
    for d in dir.ancestors() {
        if let Some(Value::Object(o)) =
            files::read_json::<Value>(&d.join("package.json")).and_then(|p| p.get("prettier").cloned())
        {
            return Some(o);
        }
        for name in [
            ".prettierrc",
            ".prettierrc.json",
            ".prettierrc.yaml",
            ".prettierrc.yml",
            ".prettierrc.json5",
            ".prettierrc.toml",
        ] {
            if let Ok(text) = std::fs::read_to_string(d.join(name)) {
                return Some(parse(&text));
            }
        }
        let code = ["js", "cjs", "mjs", "ts", "cts", "mts"]
            .iter()
            .any(|e| is_file(d.join(format!(".prettierrc.{e}"))) || is_file(d.join(format!("prettier.config.{e}"))));
        if code {
            return None;
        }
    }
    None
}
/// A .prettierrc's text: JSON, or else YAML's or TOML's simple "key: value" lines (nesting such as "overrides" is
/// left out).
pub fn parse(text: &str) -> Map<String, Value> {
    if let Ok(Value::Object(o)) = serde_json::from_str::<Value>(text) {
        return o;
    }
    let mut o = Map::new();
    let braced = text.lines().any(|l| l.trim_start().starts_with('{'));
    for line in text.lines() {
        if !braced && line.starts_with([' ', '\t']) {
            continue;
        }
        let line = line.split(" #").next().unwrap_or_default().trim().trim_end_matches([',', '}']);
        let Some((k, v)) = line.split_once(':').or_else(|| line.split_once('=')) else { continue };
        let (k, v) = (k.trim().trim_matches(['"', '\'']), v.trim());
        if k.is_empty() || k.starts_with('#') || k.starts_with("//") || v.is_empty() {
            continue;
        }
        let value = match v {
            "true" => Value::Bool(true),
            "false" => Value::Bool(false),
            _ => match v.parse::<i64>() {
                Ok(n) => n.into(),
                Err(_) => v.trim_matches(['"', '\'']).into(),
            },
        };
        o.insert(k.to_string(), value);
    }
    o
}
