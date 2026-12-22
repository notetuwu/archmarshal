// Making room for a model on this computer before it's asked: whatever else is loaded is taken out first, so there is
// only ever one, one request at a time.
use super::Loaded;
use super::loaded::{LET_IN, busy, get_json, in_use, loaded_local, names, same, unload};
use crate::base::task::Line;
use crate::base::*;
use crate::gamestate::{card_held, held_words};
use crate::shared::types::{Provider, ProviderKind};

thread_local! {
    static TURN: Line = Line::default();
}

/// Before a model on this computer is asked: whatever else is loaded is taken out first, so there is only ever one.
/// Fails with the kind "LocalBusy" when the loaded one is at work, or when nobody asked for this just now (`auto`: work
/// that starts by itself never changes what is loaded). One request is looked at at a time, so two that come together
/// can't both load.
pub async fn room_for(provider: &Provider, model: &str, auto: bool) -> Res {
    if !provider.local {
        return Ok(());
    }
    // (Ollama being updated is closed and started again: a request waits for that, work of its own doesn't.)
    if provider.kind == ProviderKind::Ollama && crate::ollama::ollama_updating() {
        if auto {
            return Err(busy("Ollama is being updated."));
        }
        crate::ollama::ollama_settled(None).await?;
    }
    let (provider, model) = (provider.clone(), model.to_string());
    let line = TURN.with(Line::clone);
    // (It goes on when whoever asked has gone, as the promise did.)
    go(async move { line.run(make_room(&provider, &model, auto)).await }).await???;
    Ok(())
}
async fn make_room(provider: &Provider, model: &str, auto: bool) -> Res {
    let is_mine = |l: &Loaded| l.provider_id == provider.id && same(&l.model, model);
    if provider.kind == ProviderKind::Ollama
        && names(&get_json(&format!("{}/api/ps", provider.base_url)).await).iter().any(|n| same(n, model))
    {
        return Ok(());
    }
    let loaded = loaded_local().await;
    let others: Vec<&Loaded> = loaded.iter().filter(|l| !is_mine(l)).collect();
    if card_held() && !loaded.iter().any(is_mine) {
        return Err(busy(held_words(model)));
    }
    for l in &others {
        let why = if auto { "is loaded, and only one model at a time is".to_string() } else { in_use(l).await };
        if !why.is_empty() {
            let more = if auto { "" } else { " Try again when it's done, or pick that one." };
            return Err(busy(format!("{} ({}) {why}, so {model} wasn't loaded.{more}", l.model, l.provider)));
        }
    }
    // (Strata and Basalt take their own model out when they start another.)
    for l in &others {
        if !(["strata", "basalt"].contains(&provider.id.as_str()) && l.provider_id == provider.id) {
            unload(l).await?;
        }
    }
    if !loaded.iter().any(is_mine) {
        let it = Loaded { provider_id: provider.id.clone(), provider: provider.name.clone(), model: model.into() };
        LET_IN.with_borrow_mut(|x| x.insert(format!("{}::{model}", provider.id), (js::now(), it)));
    }
    Ok(())
}

/// Strata (or Basalt) is about to load a model (whoever asked): the other servers' models are taken out first.
pub async fn room_for_strata() -> Res {
    room_for_start("strata", false).await
}
/// The same for Basalt; `force`: the person said to take out one that's answering.
pub async fn room_for_basalt(force: bool) -> Res {
    room_for_start("basalt", force).await
}
async fn room_for_start(mine: &str, force: bool) -> Res {
    for l in loaded_local().await {
        if l.provider_id == mine {
            continue;
        }
        let why = if force { String::new() } else { in_use(&l).await };
        if !why.is_empty() {
            return Err(busy(format!("{} ({}) {why}. Try again when it's done.", l.model, l.provider)));
        }
        unload(&l).await?;
    }
    Ok(())
}

/// Gets a model ready for an app that is about to ask it.
pub async fn ready_for_app(provider: &Provider, model: &str, signal: Option<&Signal>, auto: bool) -> Res {
    if !provider.local {
        return Ok(());
    }
    room_for(provider, model, auto).await?;
    let ready = async {
        if provider.id == "strata" {
            crate::strata::strata_ready(model, signal).await
        } else if provider.id == "basalt" {
            crate::basalt::basalt_ready(model, signal).await
        } else if provider.kind == ProviderKind::Ollama && !crate::ollama::ensure_ollama(false).await {
            Err(Fail::new("Ollama isn't running. Start it under Settings → Local models."))
        } else {
            Ok(())
        }
    };
    let r = ready.await;
    if r.is_err() {
        LET_IN.with_borrow_mut(|x| x.shift_remove(&format!("{}::{model}", provider.id)));
    }
    r
}
