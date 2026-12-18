// Small helpers for talking to model servers over HTTP: the key header, a JSON request with a time limit, the lines of
// a streamed answer, and an error answer turned into an error.
use crate::base::*;
use crate::shared::types::Provider;
use futures_util::StreamExt;
use futures_util::stream::LocalBoxStream;
use std::time::Duration;

/// The key header, when the provider has a key.
pub fn auth(p: &Provider) -> Vec<(&'static str, String)> {
    key_header(p.api_key.as_deref())
}
pub fn key_header(key: Option<&str>) -> Vec<(&'static str, String)> {
    match key {
        Some(k) if !k.is_empty() => vec![("Authorization", format!("Bearer {k}"))],
        _ => vec![],
    }
}

/// What a failed request says, as Node's fetch says it: "fetch failed", or a time limit that ran out.
pub fn fetch_err(e: reqwest::Error) -> Fail {
    if e.is_timeout() {
        Fail::kind("TimeoutError", "The operation was aborted due to timeout")
    } else {
        Fail::new("fetch failed")
    }
}
/// A request with headers and a time limit, sent.
pub async fn get(url: &str, headers: &[(&str, String)], ms: u64) -> Res<reqwest::Response> {
    let mut r = client::http().get(url).timeout(Duration::from_millis(ms));
    for (k, v) in headers {
        r = r.header(*k, v);
    }
    r.send().await.map_err(fetch_err)
}

/// GET as JSON within `ms`. A status that isn't 2xx is an error saying it and the start of what came with it.
pub async fn get_json(url: &str, headers: &[(&str, String)], ms: u64) -> Res<Value> {
    let work = async {
        let res = get(url, headers, ms).await?;
        let status = res.status();
        if !status.is_success() {
            let text = res.text().await.unwrap_or_default();
            let said = js::cut(&text, 160);
            let said = if said.is_empty() { status.canonical_reason().unwrap_or("") } else { said };
            bail!("{} {said}", status.as_u16());
        }
        let b = res.bytes().await.map_err(fetch_err)?;
        Ok(serde_json::from_slice(&b)?)
    };
    tokio::time::timeout(Duration::from_millis(ms), work)
        .await
        .unwrap_or_else(|_| Err(Fail::kind("TimeoutError", "The operation was aborted due to timeout")))
}

/// The lines of a streamed response, as they arrive (trimmed, empty ones left out).
pub fn lines(res: reqwest::Response) -> LocalBoxStream<'static, Res<String>> {
    struct At {
        body: LocalBoxStream<'static, reqwest::Result<bytes::Bytes>>,
        buf: Vec<u8>,
        ended: bool,
    }
    let at = At { body: res.bytes_stream().boxed_local(), buf: Vec::new(), ended: false };
    futures_util::stream::unfold(at, |mut at| async move {
        loop {
            if let Some(nl) = at.buf.iter().position(|b| *b == b'\n') {
                let line: Vec<u8> = at.buf.drain(..=nl).collect();
                let text = String::from_utf8_lossy(&line[..nl]);
                let text = js::trim(&text);
                if !text.is_empty() {
                    return Some((Ok(text.to_string()), at));
                }
                continue;
            }
            if at.ended {
                let rest = std::mem::take(&mut at.buf);
                let text = String::from_utf8_lossy(&rest);
                let text = js::trim(&text);
                return (!text.is_empty()).then(|| (Ok(text.to_string()), at));
            }
            match at.body.next().await {
                Some(Ok(b)) => at.buf.extend_from_slice(&b),
                Some(Err(e)) => {
                    at.ended = true;
                    at.buf.clear();
                    return Some((Err(e.into()), at));
                }
                None => at.ended = true,
            }
        }
    })
    .boxed_local()
}

/// The error a model server's answer that isn't 2xx stands for: what it said, or its status. One that says the model
/// can't use tools is of the kind "NoToolsError" (the caller asks again without them).
pub fn failure(status: reqwest::StatusCode, body: &str) -> Fail {
    let mut msg = js::cut(body, 300).to_string();
    if let Ok(j) = serde_json::from_str::<Value>(body) {
        let e = match &j {
            Value::Array(a) => a.first().and_then(|x| x.get("error")),
            Value::Object(o) => o.get("error"),
            _ => None,
        };
        match e {
            Some(Value::String(s)) => msg = s.clone(),
            Some(e) => {
                if let Some(m) = e.get("message").filter(|m| js::truthy(m)) {
                    msg = js::text(m);
                }
            }
            None => {}
        }
    }
    if re!(r"(?i)does not support tools|tool(s)? (use|calling) is not supported|No endpoints found that support tool")
        .is_match(&msg)
    {
        return Fail::kind("NoToolsError", msg);
    }
    if msg.is_empty() {
        msg = format!("{} {}", status.as_u16(), status.canonical_reason().unwrap_or(""));
    }
    Fail::new(msg)
}
/// The same, reading the answer's body.
pub async fn fail_with(res: reqwest::Response) -> Fail {
    let status = res.status();
    let body = res.text().await.unwrap_or_default();
    failure(status, &body)
}
