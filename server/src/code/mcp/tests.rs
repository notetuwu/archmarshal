// The MCP server: its tools as the TypeScript lists them, and the JSON-RPC line (what isn't a POST, what isn't JSON,
// a notification, a ping, a batch, a method it doesn't have, a token it doesn't know).
use super::common::Token;
use super::tokens::TOKENS;
use crate::base::*;
use std::cell::RefCell;

#[test]
fn tools_as_the_typescript_lists_them() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("../harness/from_ts.json")).unwrap();
    let ts = cases.iter().find(|c| c["f"] == "mcpTools").unwrap();
    let rust = json!({
        "models": super::tools::models_tool(),
        "research": super::tools::research_tool(),
        "loop": super::tools::loop_tools(),
        "browser": super::browser_tools::browser_tools(),
    });
    // (Compared as text: the order of the keys is the TypeScript's too.)
    assert_eq!(js::json(&rust), js::json(&ts["out"]));
}

async fn post(url: &str, body: &str) -> (u16, String, String) {
    let r = client::http()
        .post(url)
        .header("content-type", "application/json")
        .body(body.to_string())
        .send()
        .await
        .unwrap();
    let kind = r.headers().get("content-type").map(|v| v.to_str().unwrap_or("").to_string()).unwrap_or_default();
    (r.status().as_u16(), kind, r.text().await.unwrap())
}

#[test]
fn the_line() {
    task::run(async {
        let (url, _server) = crate::ai::fake::serve_routes(|req| {
            let req = req.clone();
            Box::pin(async move { super::handle_mcp(&req).await })
        })
        .await;
        let t = Rc::new(Token {
            chat_id: "c1".into(),
            stop: Signal::new(),
            apart: None,
            research: RefCell::new(None),
            lean: None,
        });
        TOKENS.with_borrow_mut(|all| all.insert("tok".into(), t));
        let at = format!("{url}/mcp/tok");
        let http = client::http();
        // (A token it doesn't know isn't its: the server's 404.)
        assert_eq!(http.post(format!("{url}/mcp/other")).send().await.unwrap().status(), 404);
        let get = http.get(&at).send().await.unwrap();
        assert_eq!((get.status().as_u16(), get.headers()["allow"].to_str().unwrap()), (405, "POST"));
        assert_eq!(http.put(&at).send().await.unwrap().status(), 405);
        let del = http.delete(&at).send().await.unwrap();
        assert_eq!((del.status().as_u16(), del.text().await.unwrap()), (200, "{}".to_string()));
        let parse = r#"{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}"#;
        assert_eq!(post(&at, "{nope").await, (400, "application/json".into(), parse.into()));
        assert_eq!(post(&at, r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#).await.0, 202);
        assert_eq!(post(&at, "").await.0, 202);
        let (status, kind, body) = post(&at, r#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#).await;
        assert_eq!(
            (status, kind.as_str(), body.as_str()),
            (200, "application/json", r#"{"jsonrpc":"2.0","id":1,"result":{}}"#)
        );
        let (_, _, body) = post(&at, r#"[{"jsonrpc":"2.0","id":"a","method":"ping"},{"jsonrpc":"2.0","method":"x"},{"jsonrpc":"2.0","id":2,"method":"nope"}]"#).await;
        assert_eq!(
            body,
            r#"[{"jsonrpc":"2.0","id":"a","result":{}},{"jsonrpc":"2.0","id":2,"error":{"code":-32601,"message":"Method not found: nope"}}]"#
        );
        TOKENS.with_borrow_mut(|all| all.remove("tok"));
    });
}

#[test]
fn a_call_as_a_stream() {
    task::run(async {
        let (url, _server) = crate::ai::fake::serve_routes(|req| {
            let req = req.clone();
            Box::pin(async move { super::handle_mcp(&req).await })
        })
        .await;
        let t = Rc::new(Token {
            chat_id: "c1".into(),
            stop: Signal::new(),
            apart: None,
            research: RefCell::new(None),
            lean: None,
        });
        TOKENS.with_borrow_mut(|all| all.insert("tok2".into(), t));
        let call =
            r#"{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"nothing_like_it","arguments":{}}}"#;
        let (status, kind, body) = post(&format!("{url}/mcp/tok2"), call).await;
        assert_eq!((status, kind.as_str()), (200, "text/event-stream"));
        assert!(body.starts_with(": working\n\nevent: message\ndata: "), "{body}");
        assert!(
            body.contains(r#""isError":true"#) && body.contains("This chat isn't part of a project (any more)."),
            "{body}"
        );
    });
}

/// A model on this computer gets Archmarshal's own tools only when the message speaks of what they're about.
#[test]
fn own_tools_for_a_local_model() {
    let own = crate::own::own_mcp_tools();
    let names = |asked: &str| -> Vec<String> {
        super::more_tools::lean(own.clone(), asked).iter().map(|t| js::text(&t["name"])).collect()
    };
    assert!(own.len() > 30);
    for asked in
        ["make me a snake game", "the model should say so when the page is empty", "make me an app for my plants"]
    {
        assert_eq!(names(asked), Vec::<String>::new(), "{asked}");
    }
    assert!(names("start a worker chat for the css").contains(&"chat_start".to_string()));
    assert!(names("switch the model to the bigger one").contains(&"model_switch".to_string()));
    assert!(names("open the settings for voice").iter().any(|n| n == "go_to"));
    assert!(names("run the tests").iter().all(|n| n.starts_with("tests_")));
}
