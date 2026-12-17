// The judge's diff: which files carry the work, and as much of them as fits.
use super::base::upto_line;
use crate::base::js;

/// What's left out of the diff the judge reads: lock files and what's generated.
pub const GENERATED: &[&str] = &[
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
pub const DIFF_CAP: usize = 60_000;
pub fn file_of(p: &str) -> &str {
    re!(r"^diff --git a/(.+?) b/").captures(p).and_then(|c| c.get(1)).map_or("", |m| m.as_str())
}
pub fn weight(f: &str) -> u8 {
    if re!(r"(?i)\.(md|txt|json|ya?ml|toml|lock|snap)$").is_match(f) {
        2
    } else if re!(r"(?i)(^|/)(tests?|__tests__|spec)/|\.(test|spec)\.[a-z]+$").is_match(f) {
        1
    } else {
        0
    }
}
/// text.split(/^(?=diff --git )/m), without the empty parts.
pub fn per_file(diff: &str) -> Vec<&str> {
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

/// The diff, as much as fits: the files that carry the work first, and the names of what didn't fit.
pub fn fit(parts: Vec<String>) -> (String, Vec<String>) {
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
