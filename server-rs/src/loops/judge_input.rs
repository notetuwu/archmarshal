// What the judge is given: the goal, the list, the checks, the diff (the work's files first), the browser's trail and
// the round's pictures; and the files it asks to read.
use super::base::{E, dir_of, tail, upto_line};
use super::look::browser_trail;
use super::plan::project_name;
use crate::base::js;
use crate::code::{Scope, hidden, scope_of};
use crate::projects::git;
use crate::shared::loops::{ItemBy, ItemState, Shot};
use crate::shared::types::Picture;
use crate::sharpen::folder_facts;
use crate::store::read_chat;
use base64::Engine;
use serde_json::Value;
use std::fs;
use std::path::Path;

/// What's left out of the diff the judge reads: lock files and what's generated.
const GENERATED: &[&str] = &[
    "**/package-lock.json",
    "**/*.lock",
    "**/pnpm-lock.yaml",
    "**/*.min.*",
    "**/*.svg",
    "**/*.map",
    "**/dist/**",
    "**/build/**",
    "**/.next/**",
    "**/coverage/**",
    "**/*.snap",
];
/// How much of the diff the judge is given, in characters.
const DIFF_CAP: usize = 60_000;

/// What the judge is given, as one message (and the round's pictures), and what it needs to give it files.
pub struct JudgeInput {
    pub text: String,
    pub images: Vec<Picture>,
    folder: String,
    names: Vec<String>,
    scope: Option<Scope>,
}

fn file_of(p: &str) -> &str {
    re!(r"^diff --git a/(.+?) b/").captures(p).and_then(|c| c.get(1)).map_or("", |m| m.as_str())
}
fn weight(f: &str) -> u8 {
    if re!(r"(?i)\.(md|txt|json|ya?ml|toml|lock|snap)$").is_match(f) {
        2
    } else if re!(r"(?i)(^|/)(tests?|__tests__|spec)/|\.(test|spec)\.[a-z]+$").is_match(f) {
        1
    } else {
        0
    }
}
/// text.split(/^(?=diff --git )/m), without the empty parts.
fn per_file(diff: &str) -> Vec<&str> {
    let mut starts: Vec<usize> = Vec::new();
    for (i, _) in diff.match_indices("diff --git ") {
        if i == 0 || diff.as_bytes()[i - 1] == b'\n' {
            starts.push(i);
        }
    }
    let mut cuts = vec![0];
    cuts.extend(starts.into_iter().filter(|&i| i != 0));
    cuts.push(diff.len());
    cuts.windows(2).map(|w| &diff[w[0]..w[1]]).filter(|p| !p.is_empty()).collect()
}

impl JudgeInput {
    fn kept(&self, file: &str) -> bool {
        self.scope.as_ref().is_some_and(|s| hidden(s, file))
    }
    /// The files the judge asked to read, as they are now (the project's own, a few, each cut to its start).
    pub fn files(&self, paths: &Value) -> String {
        let asked = paths.as_array().cloned().unwrap_or_default();
        let wanted = asked.iter().map(|x| if js::truthy(x) { js::text(x) } else { String::new() });
        let wanted = wanted.map(|f| re!(r"^\./").replace(&f.replace('\\', "/"), "").into_owned());
        let wanted: Vec<String> = wanted.filter(|f| self.names.contains(f) && !self.kept(f)).take(4).collect();
        let out: Vec<String> = wanted
            .iter()
            .map(|f| {
                let Ok(bytes) = fs::read(Path::new(&self.folder).join(f)) else {
                    return format!("--- {f}: it can't be read.");
                };
                let body = String::from_utf8_lossy(&bytes);
                let n = js::len(&body);
                let more = if n > 9000 {
                    format!(" (its first 9,000 of {} characters)", js::grouped(n as f64))
                } else {
                    String::new()
                };
                format!("--- {f}{more}\n{}", js::cut(&body, 9000))
            })
            .collect();
        out.join("\n\n")
    }
}

/// The diff, as much as fits: the files that carry the work first, and the names of what didn't fit.
fn fit(parts: Vec<String>) -> (String, Vec<String>) {
    let mut patch = String::new();
    let mut plen = 0;
    let mut out: Vec<String> = Vec::new();
    for p in parts {
        let room = DIFF_CAP.saturating_sub(plen);
        let n = js::len(&p);
        if n <= room {
            patch.push_str(&p);
            plen += n;
        } else if room > 6000 && out.is_empty() {
            let cut = format!(
                "{}… (cut here: {} more characters of this file's changes)\n",
                upto_line(&p, room - 200),
                js::grouped((n - room) as f64)
            );
            plen += js::len(&cut);
            patch.push_str(&cut);
            out.push(format!("{} (its end)", file_of(&p)));
        } else {
            out.push(file_of(&p).to_string());
        }
    }
    (patch, out)
}

/// What the judge is given, as one message (and the round's pictures).
pub async fn judge_input(e: &E, r: usize, folder: &str) -> JudgeInput {
    let chat = read_chat(&e.chat_id);
    let base = chat.as_ref().and_then(|c| c.place.as_ref()).and_then(|p| p.base.clone()).unwrap_or_default();
    // (What the project keeps from the model is kept from the judge, too.)
    let scope = chat.as_ref().map(|c| scope_of(c, folder));
    drop(chat);
    let mut input =
        JudgeInput { text: String::new(), images: Vec::new(), folder: folder.into(), names: Vec::new(), scope };
    let excludes: Vec<String> = GENERATED.iter().map(|g| format!(":(exclude,glob){g}")).collect();
    let mut diff_args = vec!["diff", "--no-color", &base, "HEAD", "--", "."];
    diff_args.extend(excludes.iter().map(String::as_str));
    let (stat, diff, files) = futures_util::join!(
        async {
            if base.is_empty() {
                None
            } else {
                Some(git(folder, &["diff", "--stat=120", &base, "HEAD"], &[], None).await)
            }
        },
        async { if base.is_empty() { None } else { Some(git(folder, &diff_args, &[], None).await) } },
        git(folder, &["ls-files"], &[], None),
    );
    // The whole diff of the loop so far, up to a generous length (a judge reads fast): the files that carry the work
    // first (source before tests, notes and settings; of those the most changed first), each whole unless it alone is
    // huge. What doesn't fit is named, so the judge can ask to read it.
    let diff_out = diff.map(|d| d.out).unwrap_or_default();
    let mut parts: Vec<String> = per_file(&diff_out)
        .into_iter()
        .map(|p| {
            if input.kept(file_of(p)) {
                let first = p.split('\n').next().unwrap_or("");
                format!("{first}\n(Not shown: this file is kept from the models by the project's settings.)\n")
            } else {
                p.to_string()
            }
        })
        .collect();
    drop(diff_out);
    parts.sort_by(|x, y| weight(file_of(x)).cmp(&weight(file_of(y))).then(js::len(y).cmp(&js::len(x))));
    let (patch, out) = fit(parts);
    input.names = files.out.split('\n').filter(|l| !l.is_empty()).map(String::from).collect();
    let shots: Vec<Shot> = e.round(r, |r| {
        let all = r.shots.clone().unwrap_or_default();
        all[all.len().saturating_sub(3)..].to_vec()
    });
    for s in &shots {
        if let Ok(b) = fs::read(dir_of(&e.chat_id).join("shots").join(&s.name))
            && b.len() < 3_000_000
        {
            let data = base64::engine::general_purpose::STANDARD.encode(&b);
            input.images.push(Picture { kind: "image/png".into(), data });
        }
    }
    let trail = browser_trail(e, r, folder);
    let checks: Vec<String> = e.with(|s| {
        let round = &s.l.rounds[r];
        round
            .checks
            .iter()
            .flatten()
            .map(|c| {
                let state = match (c.name.starts_with("look "), c.ok) {
                    (true, true) => "what was measured",
                    (true, false) => "NEW FINDINGS",
                    (false, true) => "passed",
                    (false, false) => "FAILED",
                };
                let said = match s.outputs.as_ref().and_then(|o| o.get(&c.name)).filter(|x| !x.is_empty()) {
                    Some(o) => tail(o, if c.ok { 500 } else { 2500 }),
                    None => c.detail.clone().unwrap_or_default(),
                };
                let lines: Vec<String> = said.split('\n').map(|l| format!("    {l}")).collect();
                format!("- {}: {state}\n{}", c.name, lines.join("\n"))
            })
            .collect()
    });
    let (goal, items, n) = e.with(|s| {
        let items: Vec<String> = s
            .l
            .items
            .iter()
            .filter(|i| i.state != ItemState::Dropped && !(i.by == Some(ItemBy::Person) && i.state == ItemState::Done))
            .map(|i| {
                let accepted = i.state == ItemState::Done && i.by == Some(ItemBy::Judge);
                format!("{}: {}{}", i.id, i.text, if accepted { "  [accepted in an earlier round]" } else { "" })
            })
            .collect();
        (js::trim(&s.l.goal).to_string(), items, s.l.rounds[r].n)
    });
    let names = &input.names;
    let mut text = vec![
        format!("The goal:\n\n{goal}"),
        format!("The checklist:\n{}", items.join("\n")),
        format!(
            "Automatic checks after round {n}:\n{}",
            if checks.is_empty() {
                "(None could be run: the project has no test or build script, and no page was looked at.)".into()
            } else {
                checks.join("\n")
            }
        ),
        format!("The project:\n{}", folder_facts(folder, Some(&project_name(&e.chat_id)))),
        format!(
            "Its files ({}):\n{}{}",
            names.len(),
            names[..names.len().min(120)].join("\n"),
            if names.len() > 120 { "\n…" } else { "" }
        ),
        format!("What changed since the work started:\n{}", {
            let s = stat.map(|s| js::trim(&s.out).to_string()).unwrap_or_default();
            if s.is_empty() { "(nothing)".to_string() } else { s }
        }),
        format!(
            "The diff, all of it{}:\n{}",
            if out.is_empty() {
                String::new()
            } else {
                format!(" but for what didn't fit: {} (ask to \"look\" at a file you need)", out.join(", "))
            },
            if patch.is_empty() { "(nothing)" } else { &patch }
        ),
    ];
    if !trail.is_empty() {
        let lines: Vec<String> = trail.iter().map(|l| format!("- {l}")).collect();
        text.push(format!(
            "What was done in the builder's browser this round, and what the browser's tools answered (their own words, in order):\n{}",
            lines.join("\n")
        ));
    }
    let k = input.images.len();
    text.push(if k > 0 {
        let of: Vec<String> = shots.iter().take(k).enumerate().map(|(i, s)| format!("{}. {}", i + 1, s.of)).collect();
        format!("{k} screenshot{} attached: {}.", if k == 1 { " is" } else { "s are" }, of.join("; "))
    } else {
        "No screenshots were taken: what can only be seen (layout, looks) isn't shown by anything here.".into()
    });
    input.text = text.join("\n\n");
    input
}
