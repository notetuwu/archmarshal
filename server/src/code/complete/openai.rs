// Asking a server of OpenAI's kind (Strata, llama.cpp, the online ones) and Claude.
use super::request::{Job, chat_messages, failed, look, post};
use super::settings::sized;
use crate::ai::{Ask, ask_model};
use crate::base::*;
use crate::code::workspace::common::bad;
use crate::shared::network::ModelPlace;
use crate::shared::types::CloudId;
use std::cell::RefCell;
use std::collections::HashSet;

thread_local! {
    /// Models that want their answer's length under OpenAI's newer name (and no temperature).
    static NEW_STYLE: RefCell<HashSet<String>> = RefCell::default();
}

pub async fn open_ai(j: &Job) -> Res<String> {
    let p = &j.provider;
    if p.id == "strata" || p.id == "basalt" {
        // (Strata and Basalt serve one model at a time, and starting one takes a while and ends what the other is doing.)
        let d = look(&format!("{}/models", p.base_url), p, &j.signal).await.unwrap_or(Value::Null);
        let served: Vec<String> = d["data"]
            .as_array()
            .map(|m| m.iter().map(|m| super::ollama::text_of(&m["id"]).to_lowercase()).collect())
            .unwrap_or_default();
        let has = if p.id == "basalt" {
            served.iter().any(|s| crate::basalt::same_pack(s, &j.model))
        } else {
            served.contains(&j.model.to_lowercase())
        };
        if !has {
            if !j.wake {
                return Err(bad(
                    409,
                    &format!(
                        "{} isn't running {} right now, and a suggestion doesn't start a model. Start it from a chat, or allow it under Settings → Code editor (\"Start the model when it isn't running\").",
                        p.name, j.model
                    ),
                ));
            }
            // (Starting takes longer than a suggestion waits: the model goes on starting, and the next one is answered.)
            crate::local::room_for(p, &j.model, true).await?;
            let ready = if p.id == "basalt" {
                crate::basalt::basalt_ready(&j.model, Some(&j.signal)).await
            } else {
                crate::strata::strata_ready(&j.model, Some(&j.signal)).await
            };
            if let Err(e) = ready {
                return Err(if j.signal.aborted() {
                    bad(409, &format!("{} is starting {}: suggestions come once it's running.", p.name, j.model))
                } else {
                    e
                });
            }
        }
    }
    let key = format!("{}::{}", p.id, j.model);
    loop {
        let new = NEW_STYLE.with_borrow(|n| n.contains(&key));
        let mut body = json!({ "model": j.model, "messages": chat_messages(j), "stream": false });
        if new {
            body["max_completion_tokens"] = json!(sized(j.size).tokens);
        } else {
            body["max_tokens"] = json!(sized(j.size).tokens);
            body["temperature"] = json!(0.1);
        }
        // (Local servers are llama.cpp's kind: this keeps a thinking model from using the room up before it answers.)
        if p.place != ModelPlace::Online {
            body["chat_template_kwargs"] = json!({ "enable_thinking": false });
        }
        let res = post(&format!("{}/chat/completions", p.base_url), p, &body, &j.signal).await?;
        let ok = res.status().is_success();
        if p.cloud == Some(CloudId::Gemini) && ok {
            crate::usage::count_gemini(&j.model);
        }
        if ok {
            let d: Value = j.signal.race(res.json()).await??;
            let c = &d["choices"][0];
            let text = c["message"]["content"].as_str().unwrap_or("").to_string();
            if js::trim(&text).is_empty() && c["finish_reason"] == "length" {
                bail!(
                    "{} thought until its room was used up and never answered. Pick a model that answers straight away for suggestions.",
                    j.model
                );
            }
            return Ok(text);
        }
        let why = failed(res).await;
        if !new && re!(r"(?i)max_completion_tokens|temperature").is_match(&why) {
            NEW_STYLE.with_borrow_mut(|n| n.insert(key.clone()));
            continue;
        }
        bail!("{why}");
    }
}

pub async fn claude(j: &Job) -> Res<String> {
    let a = Ask::plain(j.provider.clone(), &j.model, chat_messages(j), j.signal.clone());
    Ok(ask_model(a).await?.text)
}
