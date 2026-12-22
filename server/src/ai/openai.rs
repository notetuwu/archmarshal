// Asking a model through the OpenAI chat API (Strata, Basalt, other servers, services with a key): the answer streams in, with its thinking and the tool calls pieced together.
use super::http::{auth, fail_with, fetch_err, lines};
use super::ollama::tools;
use super::openai_body::{Body, message};
use super::pieces::Pieces;
use super::{Answer, Ask, gemini};
use crate::base::*;
use crate::shared::network::ModelPlace;
use crate::shared::types::{CloudId, StrataEffort};
use futures_util::StreamExt;

pub async fn ask_openai(a: Ask) -> Res<Answer> {
    if a.provider.id != "basalt" {
        return ask_server(a).await;
    }
    // (Basalt serves one pack at a time too, and its errors are said in words a person can act on.)
    crate::basalt::basalt_ready(&a.model, Some(&a.signal)).await?;
    ask_server(a).await.map_err(|e| Fail { message: crate::basalt::plain_error(&e.message), ..e })
}
async fn ask_server(a: Ask) -> Res<Answer> {
    let google = a.provider.cloud == Some(CloudId::Gemini);
    match ask_once(&a, google, false).await {
        // (Signatures Gemini doesn't take, another model's say: asked again without them.)
        Err(e) if google && gemini::about_signature(&e.message) => ask_once(&a, google, true).await,
        got => got,
    }
}
async fn ask_once(a: &Ask, google: bool, unsigned: bool) -> Res<Answer> {
    let strata = a.provider.id == "strata";
    let basalt = a.provider.id == "basalt";
    let set = || crate::store::read_settings().ai.clone();
    let effort = a.level.unwrap_or_else(|| if basalt { set().basalt_effort } else { set().strata_effort });
    let effort = if basalt && effort == StrataEffort::Off { StrataEffort::Low } else { effort }; // (Mistral always thinks)
    // (Strata serves one model at a time: this one is started first when it isn't the one running.)
    if strata {
        crate::strata::strata_ready(&a.model, Some(&a.signal)).await?;
    }
    let body = Body {
        model: &a.model,
        messages: a
            .messages
            .iter()
            .map(|m| message(m, |i, c| google.then(|| gemini::sent_back(i, c, unsigned)).flatten()))
            .collect(),
        stream: true,
        tools: tools(&a.tools),
        // (Strata answers a request without sampling settings at the model card's temperature of 1.0, and its release
        // notes say a reply then sometimes skips a tool call: with tools, a lower one is asked for.)
        temperature: (strata && !a.tools.is_empty()).then_some(0.6),
        max_tokens: a.most.filter(|n| *n != 0),
        // (Local servers are llama.cpp's kind: this keeps a thinking model from thinking when it was told not to, as
        // for code completion. Online services have no such switch. Strata is told the level with every request, so
        // a change counts from the next message, without a new start.)
        chat_template_kwargs: ((a.no_think || (strata && effort == StrataEffort::Off))
            && a.provider.place != ModelPlace::Online)
            .then(|| json!({ "enable_thinking": false })),
        reasoning_effort: None,
    };
    let body = Body {
        reasoning_effort: ((strata || basalt) && body.chat_template_kwargs.is_none()).then_some(effort),
        ..body
    };
    let mut r = client::http()
        .post(format!("{}/chat/completions", a.provider.base_url))
        .header("Content-Type", "application/json")
        .body(js::json(&body));
    drop(body);
    for (k, v) in auth(&a.provider) {
        r = r.header(k, v);
    }
    let res = a.signal.race(r.send()).await?.map_err(fetch_err)?;
    // (A Gemini key's requests a day are limited per model, and Google doesn't say how many were made: counted here.)
    if google && res.status().is_success() {
        crate::usage::count_gemini(&a.model);
    }
    if !res.status().is_success() {
        return Err(a.signal.race(fail_with(res)).await?);
    }
    let mut out = Answer::default();
    let mut calls = Pieces::default();
    let mut hold = super::leaked::Hold::default();
    let mut said = lines(res);
    while let Some(line) = a.signal.race(said.next()).await? {
        let line = line?;
        let Some(data) = line.strip_prefix("data:") else { continue };
        let data = js::trim(data);
        if data == "[DONE]" {
            break;
        }
        let Ok(d) = serde_json::from_str::<Value>(data) else { continue };
        if let Some(e) = d.get("error").filter(|e| js::truthy(e)) {
            let m = e.get("message").filter(|m| js::truthy(m)).unwrap_or(e);
            bail!("{}", js::text(m));
        }
        let delta = d.pointer("/choices/0/delta").filter(|x| js::truthy(x)).cloned().unwrap_or(Value::Null);
        let thought = delta.get("reasoning_content").filter(|x| js::truthy(x)).or_else(|| delta.get("reasoning"));
        if let Some(Value::String(t)) = thought.filter(|t| js::truthy(t)) {
            (a.on_thinking)(t);
        }
        if let Some(Value::String(c)) = delta.get("content").filter(|c| js::truthy(c)) {
            out.text.push_str(c);
            // (A tool call written into the text is held back, and taken for a call below: leaked.rs.)
            let shown = hold.next(&out.text);
            if !shown.is_empty() {
                (a.on_text)(shown);
            }
        }
        calls.add(&delta);
    }
    out.tool_calls = calls.done();
    if out.tool_calls.is_empty() && out.text.contains("<tool_call>") && !a.tools.is_empty() {
        (out.text, out.tool_calls) = super::leaked::calls(&out.text);
    }
    Ok(out)
}
