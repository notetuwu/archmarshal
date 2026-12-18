// Searching the library (kept six hours), a model's sizes (kept a day), and the models that fit this computer.
use super::library::*;
use crate::base::*;
use serde::Serialize;

/// Models matching a search, optionally only those with a capability (tools, thinking, vision). Kept for 6 hours.
pub async fn search_library(q: &str, cap: &str) -> Res<Rc<Vec<LibraryModel>>> {
    let key = format!("{q}|{cap}");
    let hit =
        SEARCH_CACHE.with_borrow(|c| c.get(&key).filter(|(at, _)| js::now() - at < 6 * 3_600_000).map(|h| h.1.clone()));
    if let Some(models) = hit {
        return Ok(models);
    }
    let mut qs = url::form_urlencoded::Serializer::new(String::new());
    if !q.is_empty() {
        qs.append_pair("q", q);
    }
    if !cap.is_empty() {
        qs.append_pair("c", cap);
    }
    let qs = qs.finish();
    let (one, two) = (format!("/search?{qs}"), format!("/search?{qs}&p=2"));
    let (a, b) = futures_util::join!(page(&one), page(&two));
    let pages = [a.unwrap_or_default(), b.unwrap_or_default()];
    let mut seen = std::collections::HashSet::new();
    let models: Vec<LibraryModel> =
        pages.iter().flat_map(|p| parse_search(p)).filter(|m| seen.insert(m.name.clone())).collect();
    if models.is_empty() && pages.iter().all(String::is_empty) {
        bail!("Couldn't reach ollama.com");
    }
    let models = Rc::new(models);
    SEARCH_CACHE.with_borrow_mut(|c| c.insert(key, (js::now(), models.clone())));
    Ok(models)
}
/// A model's sizes and variants. Kept for a day.
pub async fn library_tags(model: &str) -> Res<Vec<LibraryTag>> {
    let hit = tags_kept(|k| k.get(model).filter(|h| js::now() - h.at < 24 * 3_600_000).map(|h| h.tags.clone()));
    if let Some(tags) = hit {
        return Ok(tags);
    }
    let tags = parse_tags(&page(&format!("/library/{}/tags", js::encode(model))).await?, model);
    let all = tags_kept(|k| {
        k.insert(model.into(), KeptTags { at: js::now(), tags: tags.clone() });
        js::json(&*k)
    });
    // (Asked again next time when it can't be written.)
    let f = tag_file();
    if let Some(d) = f.parent() {
        let _ = std::fs::create_dir_all(d);
    }
    let _ = std::fs::write(&f, all);
    Ok(tags)
}
fn main_tags(tags: &[LibraryTag]) -> impl Iterator<Item = &LibraryTag> {
    tags.iter().filter(|t| !t.name.ends_with(":latest") && !t.name.split(':').nth(1).unwrap_or("").contains('-'))
}
/// Room a model needs beyond its download: the context and the runtime.
fn headroom_gb(size_gb: f64) -> f64 {
    (size_gb * 0.15).max(2.5)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pick {
    model: String,
    tag: String,
    #[serde(serialize_with = "crate::shared::num::f")]
    size_gb: f64,
    context: String,
    caps: Vec<String>,
    description: String,
    downloads: i64,
}
/// Current models that can use tools and fit this graphics memory, each in the biggest size that fits. The best few.
pub async fn recommend(mem_gb: f64, unified: bool, count: usize) -> Res<Vec<Pick>> {
    let usable = if unified { mem_gb * 0.65 } else { mem_gb };
    let found = search_library("", "tools").await?;
    let mut models: Vec<&LibraryModel> = found
        .iter()
        .filter(|m| !m.cloud_only && !m.sizes.is_empty() && !m.caps.iter().any(|c| c == "embedding"))
        .collect();
    let thinks = |m: &LibraryModel| m.caps.iter().any(|c| c == "thinking");
    models.sort_by(|a, b| thinks(b).cmp(&thinks(a)).then(b.downloads.cmp(&a.downloads)));
    let mut picks: Vec<Pick> = vec![];
    for m in models.into_iter().take(10) {
        let tags = library_tags(&m.name).await.unwrap_or_default();
        let mut fits: Vec<&LibraryTag> =
            main_tags(&tags).filter(|t| t.size_gb + headroom_gb(t.size_gb) <= usable).collect();
        fits.sort_by(|a, b| b.size_gb.total_cmp(&a.size_gb));
        if let Some(t) = fits.first() {
            picks.push(Pick {
                model: m.name.clone(),
                tag: t.name.clone(),
                size_gb: t.size_gb,
                context: t.context.clone(),
                caps: m.caps.clone(),
                description: m.description.clone(),
                downloads: m.downloads,
            });
        }
        if picks.len() >= count + 2 {
            break;
        }
    }
    let band = |p: &Pick| (p.size_gb / 4.0).round() as i64;
    picks.sort_by(|a, b| band(b).cmp(&band(a)).then(b.downloads.cmp(&a.downloads)));
    picks.truncate(count);
    Ok(picks)
}
