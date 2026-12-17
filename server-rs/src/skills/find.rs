// Finding skills for a topic (skills.sh and the person's own places), and a place's whole list.
use super::github::{Listed, Offered, each, id_of, offered_at, repo_files, skill_dirs, tree};
use super::installed::installed_skills;
use super::state::{parse_source, read_state};
use crate::base::*;
use serde::Serialize;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::time::Duration;

/// A skill found for a topic. installs: how many people got it through skills.sh (0: found in the person's own places).
#[derive(Clone, Debug, Serialize)]
pub struct Found {
    #[serde(flatten)]
    pub listed: Listed,
    pub installed: bool,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub installs: f64,
    pub link: String,
}
thread_local! {
    static SEARCHES: RefCell<HashMap<String, (i64, Vec<Found>)>> = RefCell::default();
}
struct Hit {
    source: String,
    skill_id: String,
    installs: f64,
}

/// Skills that fit a topic: from skills.sh (a public directory of skills in GitHub repositories, which is asked with
/// the topic's words and nothing else), and from the places the person lists in Settings → Skills. Each is looked up
/// in its repository, so it can be installed from here; one whose repository can't be read is left out. Kept for an
/// hour, so the list a button was on can be shown again.
pub async fn find_skills(query: &str) -> Res<Vec<Found>> {
    let q = js::cut(&js::one_line(&js::trim(query).to_lowercase()), 80).to_string();
    if q.is_empty() {
        return Ok(vec![]);
    }
    if let Some((at, found)) = SEARCHES.with_borrow(|s| s.get(&q).cloned())
        && js::now() - at < 3_600_000
    {
        return Ok(with_installed(found));
    }
    let words: Vec<&str> = q.split(' ').filter(|w| js::len(w) > 1).collect();
    let mut found: Vec<Found> = vec![];
    let add = |found: &mut Vec<Found>, s: Listed, installs: f64| {
        if !found.iter().any(|x| x.listed.source == s.source && x.listed.path == s.path) {
            let link = format!("https://github.com/{}/tree/HEAD/{}", s.source, s.path);
            found.push(Found { listed: s, installed: false, installs, link });
        }
    };
    // The directory: what it knows by that name, most installed first.
    let url = format!("https://skills.sh/api/search?q={}", js::encode(&q));
    let asked = client::http().get(url).header("Accept", "application/json").timeout(Duration::from_secs(12)).send();
    if let Ok(res) = asked.await {
        let d: Value = if res.status().is_success() { res.json().await.unwrap_or(Value::Null) } else { Value::Null };
        let hits: Vec<Hit> = d
            .get("skills")
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(|x| {
                        let source = x.get("source")?.as_str()?;
                        parse_source(source)?;
                        let skill_id = x.get("skillId")?.as_str()?;
                        let n = js::number(x.get("installs").unwrap_or(&Value::Null));
                        Some(Hit {
                            source: source.into(),
                            skill_id: skill_id.into(),
                            installs: if n.is_nan() { 0.0 } else { n },
                        })
                    })
                    .take(10)
                    .collect()
            })
            .unwrap_or_default();
        // (At most five repositories are opened for one search: each costs one of GitHub's hourly requests.)
        let mut sources: Vec<String> = vec![];
        for h in &hits {
            if !sources.contains(&h.source) {
                sources.push(h.source.clone());
            }
        }
        sources.truncate(5);
        let hits = Rc::new(hits);
        let got = each(sources, 3, |source| {
            let hits = hits.clone();
            async move {
                let mut out = vec![];
                let Ok(r) = repo_files(&source, false).await else { return out };
                let dirs = skill_dirs(&r);
                for h in hits.iter().filter(|x| x.source == source) {
                    let want = h.skill_id.to_lowercase();
                    let dir = dirs
                        .iter()
                        .find(|d| d.rsplit('/').next().unwrap_or("").to_lowercase() == want)
                        .or_else(|| dirs.iter().find(|d| id_of(d, &r.repo) == want));
                    if let Some(dir) = dir
                        && let Some(s) = offered_at(&r, dir).await
                    {
                        out.push((s, h.installs));
                    }
                }
                out
            }
        })
        .await;
        for (s, n) in got.into_iter().flatten() {
            add(&mut found, s, n);
        }
    }
    // The person's own places: what matches every word of the topic.
    for source in read_state().sources {
        let Ok(t) = tree(&source, false).await else { continue };
        for s in t.iter() {
            let hay = format!("{} {}", s.name, s.description).to_lowercase();
            if words.iter().all(|w| hay.contains(w)) {
                add(&mut found, s.clone(), 0.0);
            }
        }
    }
    found.sort_by(|x, y| y.installs.total_cmp(&x.installs));
    found.truncate(8);
    SEARCHES.with_borrow_mut(|s| s.insert(q, (js::now(), found.clone())));
    Ok(with_installed(found))
}
fn with_installed(mut found: Vec<Found>) -> Vec<Found> {
    let have: HashSet<String> = installed_skills().into_iter().map(|s| s.id).collect();
    for s in &mut found {
        s.installed = have.contains(&s.listed.id);
    }
    found
}

/// A place's whole list, each marked when it's here.
pub async fn catalog(source: &str, fresh: bool) -> Res<Value> {
    let t = tree(source, fresh).await?;
    let have: HashSet<String> = installed_skills().into_iter().map(|s| s.id).collect();
    let skills: Vec<Offered> =
        t.iter().map(|s| Offered { installed: have.contains(&s.id), listed: s.clone() }).collect();
    Ok(json!({ "source": source, "skills": skills, "truncated": false }))
}
