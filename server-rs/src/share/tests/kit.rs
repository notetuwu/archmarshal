// What the share server's tests share: a data folder of their own with one drive in a folder of its own, the share
// server started on a free port (its front in this process, or the real locked one), requests to it, and guests.
use crate::base::*;
use crate::share::server::{start_share_server_here, stop_share_server};
use crate::shared::drive_share::ShareMail;
use std::cell::RefCell;
use std::path::PathBuf;

pub struct Kit {
    pub data: crate::store::testing::Folder,
    pub root: tempfile::TempDir,
    pub port: u16,
    pub mails: Rc<RefCell<Vec<ShareMail>>>,
    http: reqwest::Client,
    owners: [(crate::base::serve::Server, u16); 2],
}
pub struct Got {
    pub status: u16,
    pub text: String,
    pub bytes: bytes::Bytes,
    pub json: Value,
    pub headers: reqwest::header::HeaderMap,
}
impl Got {
    pub fn header(&self, name: &str) -> String {
        self.headers.get_all(name).iter().filter_map(|v| v.to_str().ok()).collect::<Vec<_>>().join(", ")
    }
}
#[derive(Default)]
pub struct Opts {
    pub cookie: Option<String>,
    pub json: Option<Value>,
    pub body: Option<Vec<u8>>,
    pub headers: Vec<(String, String)>,
}
pub fn cookie(c: &str) -> Opts {
    Opts { cookie: Some(c.to_string()), ..Default::default() }
}
pub fn with_json(c: Option<&str>, v: Value) -> Opts {
    Opts { cookie: c.map(str::to_string), json: Some(v), ..Default::default() }
}
pub fn names(g: &Got) -> Vec<String> {
    let mut n: Vec<String> =
        g.json["entries"].as_array().map_or(vec![], |e| e.iter().map(|x| js::text(&x["name"])).collect());
    n.sort();
    n
}

impl Kit {
    /// A data folder with drive "d1" in a folder of its own; the share server started with its front here, unless
    /// `locked` (then the real program, which ARCHMARSHAL_EXE names). Mail is caught, and the public address is set.
    pub async fn start(locked: bool) -> Kit {
        let data = crate::store::testing::folder();
        let root = tempfile::Builder::new().prefix("drive-share-root-").tempdir().unwrap();
        let drives = json!({ "drives": [{ "id": "d1", "name": "Test", "path": files::text(root.path()), "color": "#d64545" }], "pinned": [] });
        std::fs::write(data.path().join("drive.json"), drives.to_string()).unwrap();
        let mails: Rc<RefCell<Vec<ShareMail>>> = Rc::default();
        let m = mails.clone();
        crate::share::mail::set_send_mail(Some(Rc::new(move |mail| {
            m.borrow_mut().push(mail);
            Box::pin(async { Ok(()) })
        })));
        crate::share::server::set_public_base("https://guests.example.test");
        no_tailscale(&data);
        let port = if locked {
            let exe = std::env::var("ARCHMARSHAL_EXE").expect("ARCHMARSHAL_EXE: a built archmarshal.exe");
            crate::locked::TEST_EXE.set(Some(exe.into()));
            crate::share::server::start_share_server(Some(0)).await.unwrap()
        } else {
            start_share_server_here(Some(0)).await.unwrap()
        };
        let http = crate::base::client::base().build().unwrap();
        let owners = [owner_server(true).await, owner_server(false).await];
        Kit { data, root, port, mails, http, owners }
    }
    pub async fn stop(self) {
        for (s, _) in &self.owners {
            s.close();
        }
        stop_share_server().await;
        crate::share::mail::set_send_mail(None);
        crate::share::server::set_public_base("");
    }
    /// Another drive besides d1 (a folder already there).
    pub fn add_drive(&self, id: &str, name: &str, path: &std::path::Path) {
        let f = self.data_file("drive.json");
        let mut v: Value = serde_json::from_str(&std::fs::read_to_string(&f).unwrap()).unwrap();
        v["drives"]
            .as_array_mut()
            .unwrap()
            .push(json!({ "id": id, "name": name, "path": files::text(path), "color": "#d64545" }));
        std::fs::write(f, v.to_string()).unwrap();
    }
    pub fn at(&self, rel: &str) -> PathBuf {
        self.root.path().join(rel)
    }
    pub fn put(&self, rel: &str, bytes: impl AsRef<[u8]>) {
        let p = self.at(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, bytes).unwrap();
    }
    pub fn exists(&self, rel: &str) -> bool {
        self.at(rel).exists()
    }
    pub fn read(&self, rel: &str) -> String {
        std::fs::read_to_string(self.at(rel)).unwrap_or_default()
    }
    pub fn data_file(&self, name: &str) -> PathBuf {
        self.data.path().join(name)
    }
    pub async fn call(&self, method: &str, url: &str, o: Opts) -> Got {
        self.call_at(self.port, method, url, o).await
    }
    async fn call_at(&self, port: u16, method: &str, url: &str, o: Opts) -> Got {
        let m = reqwest::Method::from_bytes(method.as_bytes()).unwrap();
        let mut r = self.http.request(m, format!("http://127.0.0.1:{port}{url}"));
        if let Some(c) = &o.cookie {
            r = r.header("cookie", c);
        }
        for (k, v) in &o.headers {
            r = r.header(k, v);
        }
        if let Some(j) = &o.json {
            r = r.header("content-type", "application/json").body(j.to_string());
        } else if let Some(b) = o.body {
            r = r.body(b);
        }
        let res = r.send().await.expect("an answer");
        let (status, headers) = (res.status().as_u16(), res.headers().clone());
        let bytes = res.bytes().await.unwrap_or_default();
        let text = String::from_utf8_lossy(&bytes).to_string();
        let json = serde_json::from_str(&text).unwrap_or(Value::Null);
        Got { status, text, bytes, json, headers }
    }
    /// A GET's text, or None when nothing answers (a front falling over).
    pub async fn try_text(&self, url: &str, cookie_: &str) -> Option<String> {
        let r = self.http.get(format!("http://127.0.0.1:{}{url}", self.port)).header("cookie", cookie_);
        r.send().await.ok()?.text().await.ok()
    }
    pub async fn get(&self, url: &str, cookie_: &str) -> Got {
        self.call("GET", url, cookie(cookie_)).await
    }
    /// A share and a signed-in guest of it.
    pub async fn guest(&self, email: &str, rel: &str, role: &str) -> Guest {
        let s = crate::share::store::create_share(&json!("d1"), &json!(rel), &json!(email), &json!(role), &Value::Null)
            .unwrap();
        let cookie = format!("am_share={}", crate::share::tokens::start_session(email).0);
        crate::share::server::shares_changed().await.unwrap();
        Guest { id: s.id, cookie }
    }
    /// The owner's routes, as this computer's own page asks them.
    pub async fn owner(&self, method: &str, url: &str, body: Value) -> Got {
        self.call_at(self.owners[0].1, method, url, with_json(None, body)).await
    }
    /// The same from a paired phone.
    pub async fn phone(&self, method: &str, url: &str, body: Value) -> Got {
        self.call_at(self.owners[1].1, method, url, with_json(None, body)).await
    }
}
pub struct Guest {
    pub id: String,
    pub cookie: String,
}
impl Guest {
    pub fn at(&self, route: &str, p: &str) -> String {
        format!("/api/drive/{route}?drive={}&path={}", self.id, js::encode(p))
    }
    pub fn list_url(&self, dir: &str) -> String {
        format!("/api/drive/list?drive={}&dir={}", self.id, js::encode(dir))
    }
    pub fn up_url(&self, name: &str, dir: &str) -> String {
        format!("/api/drive/upload?drive={}&dir={}&name={}", self.id, js::encode(dir), js::encode(name))
    }
}

/// The owner's routes (/api/drive-shares…) on a server of their own, as the API serves them; `local`: as this computer's
/// own page asks (else as a paired phone).
async fn owner_server(local: bool) -> (crate::base::serve::Server, u16) {
    let (l, port) = crate::base::serve::listen_free(0, 0).await.unwrap();
    let handler: crate::base::serve::Handler = Rc::new(move |req: Rc<Req>| {
        Box::pin(async move {
            // (Drive's own routes too: the owner's changes in Drive, which the shares follow.)
            let r = if req.path().starts_with("/api/drive/") {
                crate::drive::handle_drive(&req, local).await
            } else {
                crate::share::handle_drive_shares(&req, local).await
            };
            match r {
                Ok(Some(r)) => r,
                Ok(None) => crate::base::reply::json(404, &json!({ "error": "Not found." })),
                Err(e) => crate::base::reply::json(e.status.unwrap_or(500), &json!({ "error": e.message })),
            }
        })
    });
    (crate::base::serve::Server::start(l, handler), port)
}
/// Tailscale's tools as a program that isn't there, so nothing here can reach the real one (a test that sets Funnel up
/// swaps in the fake, fake_tailscale).
pub fn no_tailscale(data: &crate::store::testing::Folder) {
    let missing = files::text(data.path().join("no-tailscale.exe"));
    crate::share::funnel::use_funnel_tools(|t| {
        t.tailscale = vec![missing.clone()];
        t.winget = vec![missing];
        t.open = Rc::new(|_| Box::pin(async { Ok(()) }));
        t.reaches = Rc::new(|_| Box::pin(async { false }));
        t.patience = 300;
    });
}
/// The TypeScript tests' stand-in for Tailscale and winget (tests/fixtures/fake-tailscale.mjs, run by Node), keeping
/// its state in `state` (FAKE_TS).
pub fn fake_tailscale(state: &std::path::Path) -> (Vec<String>, Vec<String>) {
    // SAFETY: the Funnel tests are one test, and nothing else reads FAKE_TS.
    unsafe { std::env::set_var("FAKE_TS", state) };
    let fixture = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("tests")
        .join("fixtures")
        .join("fake-tailscale.mjs");
    let f = files::text(files::resolve(files::text(fixture)));
    (vec!["node".into(), f.clone(), "tailscale".into()], vec!["node".into(), f, "winget".into()])
}

/// Until `test` holds, for at most `ms`.
pub async fn until(test: impl Fn() -> bool, ms: u64) -> bool {
    let began = js::now();
    while js::now() - began < ms as i64 {
        if test() {
            return true;
        }
        sleep(50).await;
    }
    false
}

/// A whole theme with these fields over the usual one: the TypeScript tests hand over a part of one.
pub fn theme_with(part: Value) -> Option<crate::shared::theme::Theme> {
    let mut t = serde_json::to_value(crate::shared::theme::Theme::default()).ok()?;
    for (k, v) in part.as_object()? {
        if let (true, Some(from)) = (t[k].is_object(), v.as_object()) {
            t[k].as_object_mut()?.extend(from.clone());
        } else {
            t[k] = v.clone();
        }
    }
    serde_json::from_value(t).ok()
}
