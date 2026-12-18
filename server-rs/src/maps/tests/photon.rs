// Search (Photon) through the routes, with a small program of the test's own standing in for Java and Photon (run by
// Node; without Node there's nothing to check): started on 127.0.0.1 with the folder that holds photon_data,
// answered through /api/maps/search, closed to a page of another site, started again when it ends by itself, stopped,
// and removed (the jar, not the database). Nothing leaves this computer.
use super::routes::{ask, send, serve, until};
use crate::base::*;
use crate::store;

const FAKE: &str = r#"
const http = require("http");
const a = process.argv.slice(2), arg = (n) => a[a.indexOf(n) + 1];
http.createServer((q, r) => {
  const u = new URL(q.url, "http://x");
  if (u.searchParams.get("q") === "die") process.exit(3);
  r.writeHead(200, { "content-type": "application/json" });
  r.end(JSON.stringify({ path: u.pathname, q: u.searchParams.get("q"), args: a, ip: arg("-listen-ip"), dir: arg("-data-dir") }));
}).listen(Number(arg("-listen-port")), arg("-listen-ip"));
"#;

#[test]
fn search_through_a_stand_in() {
    let path = std::env::var_os("PATH").unwrap_or_default();
    let exe = if cfg!(windows) { "node.exe" } else { "node" };
    let Some(node) = std::env::split_paths(&path).map(|d| d.join(exe)).find(|p| p.is_file()) else { return };
    let data = store::testing::folder();
    let base = tempfile::tempdir().unwrap();
    let main = base.path().join("Main");
    std::fs::create_dir_all(main.join("search/photon_data")).unwrap();
    std::fs::write(main.join("search/photon_data/x.bin"), "db").unwrap();
    std::fs::create_dir_all(main.join("search/photon")).unwrap();
    std::fs::write(main.join("search/photon/photon-1.3.0.jar"), "jar").unwrap();
    let have = json!({ "search": { "version": "20261201", "bytes": 2, "at": 1 } });
    std::fs::write(data.path().join("maps.json"), json!({ "folder": files::text(&main), "have": have }).to_string())
        .unwrap();
    let fake = base.path().join("fake-photon.cjs");
    std::fs::write(&fake, FAKE).unwrap();
    // SAFETY: only this test starts Photon, and it reads this when it does.
    unsafe { std::env::set_var("MAPS_PHOTON_TEST_CMD", json!([files::text(node), files::text(&fake)]).to_string()) };
    task::run(async {
        let (at, srv) = serve().await;
        let (code, b) = send(&at, "POST", "/api/maps/photon/start", None).await;
        assert_eq!(code, 200, "{b}");
        let st = until(&at, |x| x["photon"]["state"] == "running").await;
        assert_eq!(st["urls"]["search"], "/api/maps/search");
        assert!(st["photon"]["port"].as_u64().is_some());
        let a = client::http().get(format!("{at}/api/maps/search/api?q=Kyoto&limit=3"));
        let a = a.header("origin", "http://localhost:5173").send().await.unwrap();
        assert_eq!(a.headers()["access-control-allow-origin"], "http://localhost:5173");
        let said: Value = a.json().await.unwrap();
        assert_eq!(
            (said["path"].as_str(), said["q"].as_str(), said["ip"].as_str()),
            (Some("/api"), Some("Kyoto"), Some("127.0.0.1"))
        );
        assert_eq!(said["args"][0], "serve");
        assert!(std::path::Path::new(said["dir"].as_str().unwrap()).join("photon_data").exists());
        let rev: Value = serde_json::from_str(&ask(&at, "/api/maps/search/reverse?lat=1&lon=2", &[]).await.1).unwrap();
        assert_eq!(rev["path"], "/reverse");

        // A page of another site can't search.
        let evil = [("sec-fetch-site", "cross-site"), ("origin", "https://evil.example")];
        assert_eq!(ask(&at, "/api/maps/search/api?q=x", &evil).await.0, 403);

        // Started again when it ends by itself.
        let _ = ask(&at, "/api/maps/search/api?q=die", &[]).await;
        until(&at, |x| x["photon"]["state"] != "running").await;
        let st = until(&at, |x| x["photon"]["state"] == "running").await;
        assert!(st["urls"]["search"].is_string());

        // Stopped, and then not answered.
        let (_, st) = send(&at, "POST", "/api/maps/photon/stop", None).await;
        assert_eq!((st["photon"]["state"].as_str(), &st["urls"]["search"]), (Some("stopped"), &Value::Null));
        assert_eq!(ask(&at, "/api/maps/search/api?q=x", &[]).await.0, 503);

        // Removing it takes the jar, not the database.
        let (_, st) = send(&at, "DELETE", "/api/maps/photon", None).await;
        assert_eq!(st["photon"]["state"], "none");
        assert!(main.join("search/photon_data").exists() && !main.join("search/photon").exists());
        srv.close();
    });
    unsafe { std::env::remove_var("MAPS_PHOTON_TEST_CMD") };
}
