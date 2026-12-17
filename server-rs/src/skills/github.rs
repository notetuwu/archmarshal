// Getting skills from a GitHub repository: its files (one request, kept six hours), and the skills in it.
use super::installed::is_script;
use super::read_skill_file;
use super::state::parse_source;
use crate::base::*;
use futures_util::{StreamExt, stream};
use serde::Serialize;
use std::cell::RefCell;
use std::collections::HashMap;
use std::future::Future;
use std::time::Duration;

/// A skill a place offers. path: its folder in the repository ("" when the repository is one skill).
#[derive(Clone, Debug, Default, Serialize)]
pub struct Listed {
    pub source: String,
    pub path: String,
    pub id: String,
    pub name: String,
    pub description: String,
    pub license: String,
    pub files: usize,
    pub bytes: u64,
    pub scripts: bool,
}
#[derive(Clone, Debug, Serialize)]
pub struct Offered {
    #[serde(flatten)]
    pub listed: Listed,
    pub installed: bool,
}
pub struct Repo {
    pub at: i64,
    pub key: String,
    pub owner: String,
    pub repo: String,
    pub files: Vec<(String, u64)>,
}
thread_local! {
    pub static REPOS: RefCell<HashMap<String, Rc<Repo>>> = RefCell::default();
    static LISTS: RefCell<HashMap<String, (i64, Rc<Vec<Listed>>)>> = RefCell::default();
}
pub fn raw(owner: &str, repo: &str, branch: &str, file: &str) -> String {
    let file: Vec<String> = file.split('/').map(js::encode).collect();
    format!("https://raw.githubusercontent.com/{owner}/{repo}/{}/{}", js::encode(branch), file.join("/"))
}
/// GET a URL as GitHub's raw files are got (no special headers), within `ms`.
pub async fn get(url: &str, ms: u64) -> Res<reqwest::Response> {
    Ok(client::http().get(url).timeout(Duration::from_millis(ms)).send().await?)
}
/// A raw file's text, None when GitHub doesn't have it.
pub async fn get_text(url: &str, ms: u64) -> Res<Option<String>> {
    let res = get(url, ms).await?;
    if !res.status().is_success() {
        return Ok(None);
    }
    Ok(Some(res.text().await?))
}
pub fn id_of(dir: &str, repo: &str) -> String {
    let last = dir.rsplit('/').next().filter(|s| !s.is_empty()).unwrap_or(repo).to_lowercase();
    let s = re!(r"[^a-z0-9._-]+").replace_all(&last, "-");
    let s = re!(r"^[^a-z0-9]+").replace(&s, "");
    let s = js::cut(&s, 60);
    if s.is_empty() { "skill".into() } else { s.into() }
}

/// Runs `work` on each item, a few at a time; the answers in the items' order.
pub async fn each<T, R, F: Future<Output = R>>(items: Vec<T>, n: usize, work: impl FnMut(T) -> F) -> Vec<R> {
    stream::iter(items).map(work).buffered(n.max(1)).collect().await
}

/// The files of a repository, asked of GitHub at most every six hours (one request).
pub async fn repo_files(source: &str, fresh: bool) -> Res<Rc<Repo>> {
    let Some((owner, repo)) = parse_source(source) else {
        bail!("A place to get skills from is a GitHub repository: owner/name.");
    };
    let key = format!("{owner}/{repo}").to_lowercase();
    if let Some(hit) = REPOS.with_borrow(|r| r.get(&key).cloned())
        && !fresh
        && js::now() - hit.at < 6 * 3_600_000
    {
        return Ok(hit);
    }
    let res = client::http()
        .get(format!("https://api.github.com/repos/{owner}/{repo}/git/trees/HEAD?recursive=1"))
        .header("Accept", "application/vnd.github+json")
        .timeout(Duration::from_secs(20))
        .send()
        .await?;
    match res.status().as_u16() {
        404 => bail!("There is no public repository {owner}/{repo} on GitHub."),
        403 | 429 => {
            bail!("GitHub answers only so many of these an hour, and that's used up for now. Try again in a while.")
        }
        s if !res.status().is_success() => bail!("GitHub said {s}."),
        _ => {}
    }
    let d: Value = res.json().await?;
    let files = d
        .get("tree")
        .and_then(Value::as_array)
        .map(|t| {
            t.iter()
                .filter(|t| t.get("type").and_then(Value::as_str) == Some("blob"))
                .filter_map(|t| {
                    let p = t.get("path")?.as_str()?.to_string();
                    let n = js::number(t.get("size").unwrap_or(&Value::Null));
                    Some((p, if n.is_finite() && n > 0.0 { n as u64 } else { 0 }))
                })
                .collect()
        })
        .unwrap_or_default();
    let out = Rc::new(Repo { at: js::now(), key: key.clone(), owner, repo, files });
    REPOS.with_borrow_mut(|r| r.insert(key, out.clone()));
    Ok(out)
}
/// The folders of a repository that are skills (each has a SKILL.md).
pub fn skill_dirs(r: &Repo) -> Vec<String> {
    r.files
        .iter()
        .filter(|f| re!(r"(^|/)SKILL\.md$").is_match(&f.0))
        .map(|f| re!(r"/?SKILL\.md$").replace(&f.0, "").into_owned())
        .collect()
}
/// A repository's files under a skill's folder (all of them for "").
pub fn own<'a>(r: &'a Repo, dir: &str) -> Vec<&'a (String, u64)> {
    let pre = format!("{dir}/");
    r.files.iter().filter(|f| dir.is_empty() || f.0.starts_with(&pre)).collect()
}
fn skill_md(dir: &str) -> String {
    if dir.is_empty() { "SKILL.md".into() } else { format!("{dir}/SKILL.md") }
}
/// One skill of a repository, by its folder: its SKILL.md is read for the name and description (None: none there).
pub async fn offered_at(r: &Repo, dir: &str) -> Option<Listed> {
    let md = skill_md(dir);
    if !r.files.iter().any(|f| f.0 == md) {
        return None;
    }
    let text = get_text(&raw(&r.owner, &r.repo, "HEAD", &md), 15_000).await.ok()??;
    let head = read_skill_file(&text).ok()?;
    let own = own(r, dir);
    let id = id_of(dir, &r.repo);
    Some(Listed {
        source: r.key.clone(),
        path: dir.into(),
        name: if head.name.is_empty() { id.clone() } else { head.name },
        id,
        description: head.description,
        license: head.license,
        files: own.len(),
        bytes: own.iter().map(|f| f.1).sum(),
        scripts: own.iter().any(|f| is_script(&f.0)),
    })
}
/// Every skill of a repository, with its name and description (each SKILL.md is read; kept for six hours).
pub async fn tree(source: &str, fresh: bool) -> Res<Rc<Vec<Listed>>> {
    let r = repo_files(source, fresh).await?;
    if let Some((at, hit)) = LISTS.with_borrow(|l| l.get(&r.key).cloned())
        && !fresh
        && at >= r.at
    {
        return Ok(hit);
    }
    let dirs: Vec<String> = skill_dirs(&r).into_iter().take(300).collect();
    let rr = r.clone();
    let mut skills: Vec<Listed> = each(dirs, 8, |d| {
        let r = rr.clone();
        async move { offered_at(&r, &d).await }
    })
    .await
    .into_iter()
    .flatten()
    .collect();
    skills.sort_by(|a, b| crate::ai::locale_compare(&a.name, &b.name));
    let out = Rc::new(skills);
    LISTS.with_borrow_mut(|l| l.insert(r.key.clone(), (js::now(), out.clone())));
    Ok(out)
}
