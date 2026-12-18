// The real kits, downloaded from the registries, each started through the WebSocket route: a file opened, its errors
// and (where the server has them) a completion. Run with
// `ARCHMARSHAL_KITS=<a folder of your own> cargo test --bin archmarshal real_servers -- --ignored --nocapture`:
// the kits are downloaded into that folder the first time and copied from it after.
use super::fetch::{NPM, PYPI};
use super::find::kit_dir;
use super::install::fetch_kit;
use super::servers::kit;
use crate::base::reply::whole;
use crate::base::serve::{Server, listen_free};
use crate::base::ws::Message;
use crate::base::*;
use futures_util::{SinkExt, StreamExt};
use std::path::Path;

fn copy(from: &Path, to: &Path) {
    std::fs::create_dir_all(to).unwrap();
    for e in std::fs::read_dir(from).unwrap().flatten() {
        if e.file_type().unwrap().is_dir() {
            copy(&e.path(), &to.join(e.file_name()));
        } else {
            std::fs::copy(e.path(), to.join(e.file_name())).unwrap();
        }
    }
}
async fn kits(cache: &Path) {
    for id in ["typescript", "pyrefly", "biome"] {
        let kept = cache.join(id);
        if !kept.is_dir() {
            let v = fetch_kit(kit(id), NPM, PYPI).await.unwrap();
            eprintln!("downloaded {id} {v}");
            copy(&kit_dir(id), &kept);
        } else {
            copy(&kept, &kit_dir(id));
        }
    }
}
type Ws = tokio_tungstenite::WebSocketStream<tokio::net::TcpStream>;
async fn send(ws: &mut Ws, v: Value) {
    ws.send(Message::text(js::json(&v))).await.unwrap();
}
/// The next message that answers `id`, or is the notification `method` (the server's own requests get null).
async fn wait(ws: &mut Ws, id: Option<i64>, method: Option<&str>) -> Value {
    loop {
        let m = tokio::time::timeout(Duration::from_secs(60), ws.next()).await.expect("an answer in time");
        let Some(Ok(Message::Text(t))) = m else { panic!("the socket ended: {m:?}") };
        let v: Value = serde_json::from_str(t.as_str()).unwrap();
        let name = v.get("method").and_then(Value::as_str);
        if name.is_some() && v.get("id").is_some() {
            send(ws, json!({ "jsonrpc": "2.0", "id": v["id"], "result": null })).await;
            continue;
        }
        assert_ne!(name, Some("archmarshal/exit"), "{v}");
        if (id.is_some() && v.get("id").and_then(Value::as_i64) == id) || (method.is_some() && name == method) {
            return v;
        }
    }
}
use std::time::Duration;

#[test]
#[ignore = "downloads the real kits: ARCHMARSHAL_KITS"]
fn real_servers() {
    let cache = std::path::PathBuf::from(std::env::var("ARCHMARSHAL_KITS").expect("ARCHMARSHAL_KITS"));
    task::run(async move {
        let _data = crate::store::testing::folder();
        kits(&cache).await;
        let (listener, port) = listen_free(0, 0).await.unwrap();
        let handler = Rc::new(|req: Rc<Req>| {
            Box::pin(async move {
                if req.path() == "/api/code/lsp/ws" { super::lsp_upgrade(&req) } else { whole(404, &[], "") }
            }) as Soon<Reply>
        });
        let _server = Server::start(listener, handler);
        let dir = tempfile::tempdir().unwrap();
        let root = files::text(dir.path());
        let cases = [
            ("typescript", "a.ts", "typescript", "const a: number = \"x\";\nconsole.lo\n", (1, 10), true),
            ("python", "a.py", "python", "import os\nx: int = \"a\"\nos.pa\n", (2, 5), true),
            ("css", "a.css", "css", ".a{colr:red}\n.b{}\n", (0, 3), false),
            ("html", "a.html", "html", "<div><p>hi</div>\n", (0, 3), false),
            ("json", "a.json", "json", "{\"a\":1,\"a\":2}\n", (0, 3), false),
        ];
        for (server, name, lang, text, (line, col), completes) in cases {
            let file = dir.path().join(name);
            std::fs::write(&file, text).unwrap();
            let uri = url::Url::from_file_path(&file).unwrap().to_string();
            let q = format!("server={server}&root={}", js::encode(&root));
            let tcp = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
            let (mut ws, _) =
                tokio_tungstenite::client_async(format!("ws://127.0.0.1:{port}/api/code/lsp/ws?{q}"), tcp)
                    .await
                    .unwrap();
            let caps = json!({ "textDocument": { "publishDiagnostics": {}, "completion": {}, "diagnostic": {} } });
            let root_uri = url::Url::from_directory_path(dir.path()).unwrap().to_string();
            send(&mut ws, json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "rootUri": root_uri, "capabilities": caps } })).await;
            let init = wait(&mut ws, Some(1), None).await;
            let has = init["result"]["capabilities"].as_object().cloned().unwrap_or_default();
            send(&mut ws, json!({ "jsonrpc": "2.0", "method": "initialized", "params": {} })).await;
            let doc = json!({ "uri": uri, "languageId": lang, "version": 1, "text": text });
            send(
                &mut ws,
                json!({ "jsonrpc": "2.0", "method": "textDocument/didOpen", "params": { "textDocument": doc } }),
            )
            .await;
            let errors = if has.contains_key("diagnosticProvider") {
                let p = json!({ "textDocument": { "uri": uri } });
                send(&mut ws, json!({ "jsonrpc": "2.0", "id": 2, "method": "textDocument/diagnostic", "params": p }))
                    .await;
                wait(&mut ws, Some(2), None).await["result"]["items"].clone()
            } else {
                wait(&mut ws, None, Some("textDocument/publishDiagnostics")).await["params"]["diagnostics"].clone()
            };
            let errors: Vec<&str> = errors.as_array().unwrap().iter().filter_map(|d| d["message"].as_str()).collect();
            eprintln!("{server}: {} errors, first: {:?}", errors.len(), errors.first());
            assert!(!errors.is_empty(), "{server}");
            assert_eq!(has.contains_key("completionProvider"), completes, "{server}");
            if completes {
                let p = json!({ "textDocument": { "uri": uri }, "position": { "line": line, "character": col } });
                send(&mut ws, json!({ "jsonrpc": "2.0", "id": 3, "method": "textDocument/completion", "params": p }))
                    .await;
                let r = wait(&mut ws, Some(3), None).await["result"].clone();
                let items = r.get("items").cloned().unwrap_or(r);
                eprintln!("{server}: {} completions", items.as_array().map_or(0, Vec::len));
                assert!(items.as_array().is_some_and(|i| !i.is_empty()), "{server}");
            }
            send(&mut ws, json!({ "jsonrpc": "2.0", "id": 9, "method": "shutdown" })).await;
            wait(&mut ws, Some(9), None).await;
            ws.close(None).await.unwrap();
        }
        // Every server ends once its page lets go.
        sleep(2500).await;
        assert_eq!(super::running::count(), 0);
    });
}
