// A chat's turns from start to end, asked over HTTP as the page asks them (/api/runs), against a model server that
// answers as each test writes it (fake.rs): plain answers, thinking, tools over several rounds, failures, stops, what's
// sent meanwhile, retries and redos, long chats summed up, and the pages that watch.
pub mod fake;
mod long;
mod pieces;
mod stops;
mod tools;
mod turns;

use crate::apps::{LiveApp, LiveTool, ToolDone};
use crate::base::serve::Server;
use crate::base::*;
use crate::shared::protocol::ToolResult;
use crate::shared::types::Chat;
use crate::store::testing::Folder;
use fake::Script;

/// What every test stands on: its own data folder, the fake model server, and the runs' routes served.
pub struct Here {
    pub fake: Rc<Script>,
    pub url: String,
    _server: Server,
    _data: Folder,
}
pub async fn here() -> Here {
    let data = crate::store::testing::folder();
    let fake = fake::script().await;
    let (url, server) = crate::ai::fake::serve_routes(|req| {
        let req = req.clone();
        Box::pin(async move { crate::runs::handle_runs(&req).await })
    })
    .await;
    Here { fake, url, _server: server, _data: data }
}
impl Here {
    pub async fn post(&self, path: &str, body: Value) -> (u16, Value) {
        let r = client::http().post(format!("{}{path}", self.url)).json(&body).send().await.expect("an answer");
        let status = r.status().as_u16();
        (status, r.json().await.unwrap_or(Value::Null))
    }
    pub async fn get(&self, path: &str) -> Value {
        let r = client::http().get(format!("{}{path}", self.url)).send().await.expect("an answer");
        r.json().await.unwrap_or(Value::Null)
    }
    /// A turn started; its chat's id.
    pub async fn start(&self, body: Value) -> String {
        let (status, got) = self.post("/api/runs", body).await;
        assert_eq!(status, 200, "{got}");
        got["chatId"].as_str().expect("an id").to_string()
    }
    /// The events of a chat's turn as a page gets them, to its end.
    pub async fn events(&self, id: &str) -> Vec<Value> {
        let r = client::http().get(format!("{}/api/runs/{id}/events", self.url)).send().await.expect("an answer");
        let text = r.text().await.expect("the events");
        text.lines().filter(|l| !l.is_empty()).map(|l| serde_json::from_str(l).expect("JSON")).collect()
    }
}

/// The kinds of events in order, with words that came in pieces joined.
pub fn kinds(events: &[Value]) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for e in events {
        let k = e["type"].as_str().unwrap_or("").to_string();
        if (k == "text" || k == "thinking") && out.last() == Some(&k) {
            continue;
        }
        out.push(k);
    }
    out
}
/// All the text of a kind the events said.
pub fn said(events: &[Value], kind: &str) -> String {
    events.iter().filter(|e| e["type"] == kind).filter_map(|e| e["delta"].as_str()).collect()
}
pub fn chat(id: &str) -> Chat {
    crate::store::read_chat(id).expect("the chat")
}
pub fn json_of(v: &impl serde::Serialize) -> Value {
    serde_json::to_value(v).unwrap()
}
/// What the chat is doing, as the runs say it.
pub fn state(id: &str) -> Value {
    crate::runs::run_state(id).map(|s| json_of(&s)).unwrap_or(Value::Null)
}
/// Waits until a condition holds (at most two seconds).
pub async fn until(what: &str, mut f: impl FnMut() -> bool) {
    for _ in 0..200 {
        if f() {
            return;
        }
        sleep(10).await;
    }
    panic!("never: {what}");
}

/// A tool that answers with what `f` makes of its arguments (an error: it failed).
pub fn tool(name: &str, f: impl Fn(&Map<String, Value>) -> Res<String> + 'static) -> LiveTool {
    let f = Rc::new(f);
    LiveTool {
        name: name.into(),
        label: format!("Used {name}"),
        description: format!("The {name} tool."),
        parameters: json!({ "type": "object", "properties": {} }),
        hidden: false,
        listed: None,
        saying: None,
        run: Rc::new(move |args, _ctx| {
            let f = f.clone();
            Box::pin(async move {
                let text = f(&args)?;
                Ok(ToolDone { result: ToolResult { text, ..ToolResult::default() }, ..ToolDone::default() })
            })
        }),
    }
}
/// An app with these tools, offered to every turn of this test that may use tools.
pub fn offer(tools: Vec<LiveTool>) {
    let app = LiveApp {
        id: "test".into(),
        name: "Test".into(),
        description: "An app of the test's.".into(),
        icon: String::new(),
        guide: String::new(),
        built_in: false,
        url: String::new(),
        page: String::new(),
        version: String::new(),
        enabled: true,
        running: true,
        problem: String::new(),
        wants: vec![],
        restart: false,
        examples: vec![],
        grants: Default::default(),
        launch: None,
        offered_to: None,
        tools: Rc::new(tools),
    };
    super::TEST_APPS.set(Some(vec![app]));
}
