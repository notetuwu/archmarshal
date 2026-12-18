// What the started browser answers on its port for being driven: its own process, and its page; and a WebSocket to it.
use crate::base::ws::Message;
use crate::base::{Res, client, sleep};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::time::Duration;
use tokio::net::TcpStream;
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;

pub type Ws = WebSocketStream<TcpStream>;

/// A WebSocket to the browser (ws://127.0.0.1:port/…). A picture of a whole page comes as one big message.
pub async fn connect(url: &str) -> Res<Ws> {
    let u = url::Url::parse(url)?;
    let host = u.host_str().unwrap_or("127.0.0.1").trim_start_matches('[').trim_end_matches(']').to_string();
    let tcp = crate::base::knock::connect_to(host.as_str(), u.port_or_known_default().unwrap_or(80)).await?;
    let config = WebSocketConfig::default().max_message_size(Some(512 << 20)).max_frame_size(None);
    let (ws, _) = tokio_tungstenite::client_async_with_config(url, tcp, Some(config))
        .await
        .map_err(|e| crate::base::Fail::new(e.to_string()))?;
    Ok(ws)
}

/// GET as JSON within `ms`; None when there's no answer or it isn't JSON.
pub async fn get_json(url: &str, ms: u64) -> Option<Value> {
    let work = async { client::http().get(url).send().await.ok()?.json::<Value>().await.ok() };
    tokio::time::timeout(Duration::from_millis(ms), work).await.ok().flatten()
}

/// The browser's own process id, as it says itself (0 when it doesn't say within three seconds).
pub async fn browser_pid(url: &str) -> u32 {
    let work = async {
        let mut ws = connect(url).await.ok()?;
        let ask = json!({ "id": 1, "method": "SystemInfo.getProcessInfo" }).to_string();
        ws.send(Message::Text(ask.into())).await.ok()?;
        let pid = loop {
            match ws.next().await? {
                Ok(Message::Text(t)) => {
                    let d: Value = serde_json::from_str(&t).unwrap_or_default();
                    let list = d["result"]["processInfo"].as_array().cloned().unwrap_or_default();
                    let id = list.iter().find(|p| p["type"] == "browser").map(|p| crate::base::js::number(&p["id"]));
                    break id.filter(|n| *n > 0.0 && n.is_finite()).map_or(0, |n| n as u32);
                }
                Ok(Message::Close(_)) | Err(_) => return None,
                Ok(_) => {}
            }
        };
        let _ = ws.close(None).await;
        Some(pid)
    };
    tokio::time::timeout(Duration::from_secs(3), work).await.ok().flatten().unwrap_or(0)
}

/// The browser's page to connect to, asked for again for a while (six seconds or so); None when there's none.
pub async fn page_target(port: u16) -> Option<Value> {
    for _ in 0..40 {
        let list = get_json(&format!("http://127.0.0.1:{port}/json/list"), 2000).await;
        let target = list.as_ref().and_then(Value::as_array).and_then(|l| {
            l.iter().find(|t| t["type"] == "page" && crate::base::js::truthy(&t["webSocketDebuggerUrl"])).cloned()
        });
        if target.is_some() {
            return target;
        }
        sleep(150).await;
    }
    None
}
