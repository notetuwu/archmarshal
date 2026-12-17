// The public directory (skills.sh), to browse, and what one of its skills says about itself.
// skills.sh lists skills of many GitHub repositories with how often each was installed through it (the nearest thing
// to a rating there is). Browsing asks only the directory (fast, no GitHub requests); what a skill says about itself
// is read from its repository when its row is shown, and its files are listed only when it's installed, because
// GitHub answers no more than 60 listings an hour.
use super::github::{REPOS, get_text, raw, repo_files, skill_dirs};
use super::installed::installed_skills;
use super::read_skill_file;
use super::state::parse_source;
use crate::base::*;
use serde::Serialize;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::time::Duration;

/// A skill as the directory lists it. page: where the directory shows it.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Listing {
    source: String,
    skill_id: String,
    name: String,
    #[serde(serialize_with = "crate::shared::num::f")]
    installs: f64,
    page: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    installed: Option<bool>,
}
#[derive(Clone, Debug, Default, Serialize)]
pub struct Described {
    pub description: String,
    pub text: String,
    pub dir: String,
    #[serde(skip)]
    at: i64,
}
thread_local! {
    static LISTINGS: RefCell<HashMap<String, (i64, Rc<Vec<Listing>>)>> = RefCell::default();
    /// What a skill says it is for, kept for a day.
    static DESCRIPTIONS: RefCell<HashMap<String, Described>> = RefCell::default();
}
/// What's asked when nothing is typed: a few broad words, merged, the most installed first.
const POPULAR: [&str; 7] = ["skill", "code", "design", "write", "test", "docs", "data"];

async fn directory(q: &str, limit: usize) -> Res<Vec<Listing>> {
    let url = format!("https://skills.sh/api/search?q={}&limit={limit}", js::encode(q));
    let res =
        client::http().get(url).header("Accept", "application/json").timeout(Duration::from_secs(12)).send().await?;
    if !res.status().is_success() {
        bail!("The skills directory (skills.sh) said {}.", res.status().as_u16());
    }
    let d: Value = res.json().await?;
    let list = d.get("skills").and_then(Value::as_array).cloned().unwrap_or_default();
    Ok(list
        .iter()
        .filter_map(|x| {
            let source = x.get("source")?.as_str()?;
            parse_source(source)?;
            let skill_id = x.get("skillId")?.as_str().filter(|s| js::len(s) <= 80)?;
            let name = x.get("name").filter(|n| js::truthy(n)).map_or_else(|| skill_id.to_string(), js::text);
            let n = js::number(x.get("installs").unwrap_or(&Value::Null));
            Some(Listing {
                source: source.into(),
                skill_id: skill_id.into(),
                name: js::cut(&name, 80).into(),
                installs: if n.is_nan() { 0.0 } else { n },
                page: format!("https://skills.sh/{source}/{}", js::encode(skill_id)),
                installed: None,
            })
        })
        .collect())
}
/// The directory's skills for some words, or its most installed ones when none are given. Kept for an hour.
pub async fn browse(query: &str) -> Res<Value> {
    let q = js::cut(&js::one_line(&js::trim(query).to_lowercase()), 60).to_string();
    let hit = LISTINGS.with_borrow(|l| l.get(&q).cloned()).filter(|h| js::now() - h.0 < 3_600_000);
    let list = match hit {
        Some((_, l)) => l,
        None => {
            if js::len(&q) == 1 {
                bail!("Type at least two letters.");
            }
            let got = if !q.is_empty() {
                directory(&q, 40).await?
            } else {
                let all = futures_util::future::join_all(POPULAR.iter().map(|w| directory(w, 30))).await;
                all.into_iter().flat_map(|r| r.unwrap_or_default()).collect()
            };
            let mut seen = HashSet::new();
            let mut list: Vec<Listing> = got
                .into_iter()
                .filter(|s| seen.insert(format!("{}/{}", s.source, s.skill_id).to_lowercase()))
                .collect();
            // (A search keeps the directory's own order, which is by how well it fits; the popular list goes by installs.)
            if q.is_empty() {
                list.sort_by(|a, b| b.installs.total_cmp(&a.installs));
                list.truncate(40);
            }
            let list = Rc::new(list);
            if !list.is_empty() {
                LISTINGS.with_borrow_mut(|l| l.insert(q.clone(), (js::now(), list.clone())));
            }
            list
        }
    };
    let have: HashSet<String> = installed_skills().into_iter().map(|s| s.id).collect();
    let out: Vec<Listing> = list
        .iter()
        .map(|s| Listing { installed: Some(have.contains(&s.skill_id.to_lowercase())), ..s.clone() })
        .collect();
    Ok(serde_json::to_value(out)?)
}

pub async fn describe(source: &str, skill_id: &str) -> String {
    lookup(source, skill_id).await.description
}
/// A listed skill's SKILL.md: its description, its whole text (to read before installing), and its folder in the
/// repository. Looked for where skills usually are; kept for a day ("" when it isn't in any of those places).
pub async fn lookup(source: &str, skill_id: &str) -> Described {
    let Some((owner, repo)) = parse_source(source) else { return Described::default() };
    if !re!(r"^[\w.\- ]{1,80}$").is_match(skill_id) {
        return Described::default();
    }
    let key = format!("{owner}/{repo}/{skill_id}").to_lowercase();
    if let Some(hit) = DESCRIPTIONS.with_borrow(|d| d.get(&key).cloned())
        && js::now() - hit.at < 24 * 3_600_000
    {
        return hit;
    }
    let mut out = Described::default();
    let dirs = [
        format!("skills/{skill_id}"),
        skill_id.to_string(),
        format!(".claude/skills/{skill_id}"),
        format!(".agents/skills/{skill_id}"),
        String::new(),
    ];
    for dir in dirs {
        let file = if dir.is_empty() { "SKILL.md".into() } else { format!("{dir}/SKILL.md") };
        let Ok(Some(whole)) = get_text(&raw(&owner, &repo, "HEAD", &file), 8000).await else { continue };
        let head = read_skill_file(&whole).unwrap_or_default();
        // (The repository's own SKILL.md at its top is this skill only if it carries its name.)
        if dir.is_empty() && head.name.to_lowercase() != skill_id.to_lowercase() {
            continue;
        }
        out = Described { description: head.description, text: whole, dir, at: 0 };
        break;
    }
    // Not in a usual place (a repository that sorts its skills into folders): its files are listed to find it. A listing
    // is kept for six hours and covers every skill of that repository; new ones are held to 20 an hour, so browsing
    // leaves GitHub's hourly allowance for installing.
    if out.text.is_empty() {
        let rk = format!("{owner}/{repo}").to_lowercase();
        let (known, recent) =
            REPOS.with_borrow(|r| (r.contains_key(&rk), r.values().filter(|x| js::now() - x.at < 3_600_000).count()));
        if (known || recent < 20)
            && let Ok(r) = repo_files(source, false).await
        {
            let want = skill_id.to_lowercase();
            if let Some(dir) =
                skill_dirs(&r).into_iter().find(|d| d.rsplit('/').next().unwrap_or("").to_lowercase() == want)
            {
                let file = if dir.is_empty() { "SKILL.md".into() } else { format!("{dir}/SKILL.md") };
                if let Ok(Some(text)) = get_text(&raw(&r.owner, &r.repo, "HEAD", &file), 15_000).await {
                    out.description = read_skill_file(&text).unwrap_or_default().description;
                    out.text = text;
                    out.dir = dir;
                }
            }
        }
    }
    out.at = js::now();
    DESCRIPTIONS.with_borrow_mut(|d| d.insert(key, out.clone()));
    out
}
