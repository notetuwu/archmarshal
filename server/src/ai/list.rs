// The models of every source together, for the model menu: services' lists kept a few minutes, other computers not
// waited for long, and each source with a note of how it stands.
use super::collate::locale_compare;
use super::models::models_of;
use super::providers::{KNOWN_LOCAL, OWN, cloud, providers};
use crate::base::task::{Shared, shared};
use crate::base::*;
use crate::shared::network::ModelPlace;
use crate::shared::types::*;
use std::cell::RefCell;
use std::collections::HashMap;

/// How long the list waits for another computer before it goes on with what that one listed last.
pub const NETWORK_MENU_MS: u64 = 2500;

// The services' lists change rarely and cost a request each: kept a few minutes (per key). Local servers are asked
// every time, so a model just installed or a server just started shows at once. Other computers are asked every time
// too, but the menu doesn't wait long for one: what it listed last is used meanwhile (marked stale), and the answer,
// when it comes, is kept for next time.
struct Listed {
    at: i64,
    models: Rc<Vec<ModelInfo>>,
    ms: Option<f64>,
}
type Asked = Result<Rc<Vec<ModelInfo>>, String>;
thread_local! {
    static LISTED: RefCell<HashMap<String, Listed>> = RefCell::default();
    static ASKING: RefCell<HashMap<String, Shared<Asked>>> = RefCell::default();
    static FAILED: RefCell<HashMap<String, (i64, String)>> = RefCell::default();
}

/// One computer's models, asked once at a time; kept when they come, whoever is still waiting.
fn ask_network(p: &Provider, key: &str) -> Shared<Asked> {
    if let Some(now) = ASKING.with_borrow(|a| a.get(key).cloned()) {
        return now;
    }
    let (p, k) = (p.clone(), key.to_string());
    let job = shared(async move {
        let started = js::now();
        let got = match models_of(&p).await {
            Ok(models) => {
                let models = Rc::new(models);
                let at = js::now();
                let l = Listed { at, models: models.clone(), ms: Some((at - started) as f64) };
                LISTED.with_borrow_mut(|m| m.insert(k.clone(), l));
                FAILED.with_borrow_mut(|f| f.remove(&k));
                Ok(models)
            }
            Err(e) => {
                FAILED.with_borrow_mut(|f| f.insert(k.clone(), (js::now(), e.message.clone())));
                Err(e.message)
            }
        };
        ASKING.with_borrow_mut(|a| a.remove(&k));
        got
    });
    // (It may be through already, as a promise that settled at once.)
    if job.peek().is_none() {
        ASKING.with_borrow_mut(|a| a.insert(key.to_string(), job.clone()));
    }
    job
}

fn note_of(p: &Provider, msg: &str) -> String {
    let unreachable = re!(r"(?i)abort|timeout|fetch failed|ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|ECONNRESET");
    if unreachable.is_match(msg) {
        return match p.place {
            ModelPlace::Here => "not running",
            ModelPlace::Network => "not answering",
            ModelPlace::Online => "not reachable",
        }
        .into();
    }
    if re!(r"^40[13]").is_match(msg) { "the key was refused".into() } else { js::cut(msg, 140).into() }
}

/// One source's models and how it stands.
async fn source_of(p: &Provider) -> (Rc<Vec<ModelInfo>>, Source) {
    let group = if p.cloud.is_some() || p.kind == ProviderKind::Claude {
        SourceGroup::Cloud
    } else if OWN.contains(&p.id.as_str()) || KNOWN_LOCAL.iter().any(|(id, _, _)| *id == p.id) {
        SourceGroup::Local
    } else if p.place == ModelPlace::Network {
        SourceGroup::Network
    } else {
        SourceGroup::Server
    };
    let mut source =
        Source { id: p.id.clone(), name: p.name.clone(), group, url: p.base_url.clone(), ..Source::default() };
    let tail = p.api_key.as_deref().map_or("", |k| js::from(k, -8));
    let key = format!("{}|{}|{tail}", p.id, p.base_url);
    let hit = LISTED.with_borrow(|l| l.get(&key).map(|h| (h.at, h.models.clone())));
    let got: Res<Rc<Vec<ModelInfo>>> = async {
        if p.place == ModelPlace::Network {
            let job = ask_network(p, &key);
            match tokio::time::timeout(std::time::Duration::from_millis(NETWORK_MENU_MS), job).await {
                Ok(Ok(m)) => {
                    source.ms = LISTED.with_borrow(|l| l.get(&key).and_then(|h| h.ms));
                    Ok(m)
                }
                Ok(Err(e)) => Err(Fail::new(e)),
                Err(_) => match hit {
                    Some((_, models)) => {
                        source.stale = Some(true);
                        Ok(models)
                    }
                    None => {
                        let last = FAILED.with_borrow(|f| f.get(&key).map(|(_, e)| e.clone()));
                        Err(Fail::new(last.unwrap_or_else(|| "timeout".into())))
                    }
                },
            }
        } else {
            let models = match hit {
                Some((at, m)) if !p.local && js::now() - at < 5 * 60_000 => m,
                _ => Rc::new(models_of(p).await?),
            };
            if !p.local {
                let l = Listed { at: js::now(), models: models.clone(), ms: None };
                LISTED.with_borrow_mut(|m| m.insert(key.clone(), l));
            }
            Ok(models)
        }
    }
    .await;
    match got {
        Ok(models) => {
            // (Strata's installed models are listed while it serves none: it's "not running" all the same.)
            let asleep = OWN[1..].contains(&p.id.as_str())
                && !models.is_empty()
                && models.iter().all(|m| m.starts == Some(true));
            source.models = if asleep { 0 } else { models.len() as i64 };
            if models.is_empty() {
                source.note = "running, no models yet".into();
            }
            if asleep {
                source.note = "not running".into();
            }
            (models, source)
        }
        Err(e) => {
            source.note = note_of(p, &e.message);
            (Rc::default(), source)
        }
    }
}

pub async fn list_models() -> ModelList {
    let s = crate::store::read_settings();
    let all = providers();
    let found = futures_util::future::join_all(all.iter().map(source_of)).await;
    let mut out = ModelList::default();
    for (models, source) in found {
        out.models.extend(models.iter().cloned());
        out.sources.push(source);
    }
    // Services without a key are listed too, so the page can say what's there to set up.
    for id in CloudId::ALL {
        if s.ai.keys.get(id).is_none_or(|k| k.is_empty()) {
            let (name, url) = cloud(*id);
            let group = SourceGroup::Cloud;
            let note = "no key".into();
            out.sources.push(Source {
                id: id.as_str().into(),
                name: name.into(),
                group,
                url: url.into(),
                note,
                ..Default::default()
            });
        }
    }
    order(&mut out, &all);
    out
}

/// The person's own come first (this computer, then their other ones), then Claude's, then the other services, Google
/// last. Claude Code's models stay in the order it lists them (its default and newest first); others by name.
pub fn order(out: &mut ModelList, providers: &[Provider]) {
    let rank = |p: &Provider| match (p.place, p.kind, p.cloud) {
        (ModelPlace::Here, ..) => 0,
        (ModelPlace::Network, ..) => 1,
        (_, ProviderKind::Claude, _) => 2,
        (_, _, Some(CloudId::Anthropic)) => 3,
        (_, _, Some(CloudId::Gemini)) => 5,
        _ => 4,
    };
    let mut sorted: Vec<&Provider> = providers.iter().collect();
    sorted.sort_by_key(|p| rank(p));
    let mut ids: Vec<&str> = sorted.iter().map(|p| p.id.as_str()).collect();
    // (indexOf: -1 for one that isn't there, which comes first.)
    let at = |ids: &[&str], id: &str| ids.iter().position(|x| *x == id).map_or(-1, |i| i as i64);
    out.models.sort_by(|a, b| {
        at(&ids, &a.provider_id).cmp(&at(&ids, &b.provider_id)).then_with(|| {
            if a.provider_id == "claude-code" { std::cmp::Ordering::Equal } else { locale_compare(&a.name, &b.name) }
        })
    });
    ids.extend(CloudId::ALL.iter().map(|c| c.as_str()));
    out.sources.sort_by_key(|s| at(&ids, &s.id));
}
