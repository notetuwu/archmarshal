// Map data's routes on a server of the test's own: a folder per piece (the routes read from it; a maps.json of before
// keeps working), moving a piece's files through the queue, the street map by ranges, and what a page of another site
// may not ask. Photon isn't started: its jar here is a stand-in that's never run.
use crate::base::reply::json;
use crate::base::serve::{Handler, Server, listen_free};
use crate::base::*;
use crate::maps::handle_maps;
use crate::store;
use std::path::Path;

pub(super) async fn serve() -> (String, Server) {
    let (l, port) = listen_free(0, 0).await.unwrap();
    let h: Handler = Rc::new(|req: Rc<Req>| {
        Box::pin(async move {
            match handle_maps(&req).await {
                Ok(Some(r)) => r,
                Ok(None) => json(404, &json!({})),
                Err(e) => json(e.status.unwrap_or(500), &json!({ "error": e.message })),
            }
        })
    });
    (format!("http://127.0.0.1:{port}"), Server::start(l, h))
}
pub(super) async fn send(at: &str, m: &str, p: &str, b: Option<Value>) -> (u16, Value) {
    let mut r = client::http().request(m.parse().unwrap(), format!("{at}{p}"));
    if let Some(b) = b {
        r = r.json(&b);
    }
    let a = r.send().await.unwrap();
    (a.status().as_u16(), a.json().await.unwrap_or_default())
}
pub(super) async fn ask(at: &str, p: &str, h: &[(&str, &str)]) -> (u16, String) {
    let mut r = client::http().get(format!("{at}{p}"));
    for (k, v) in h {
        r = r.header(*k, *v);
    }
    let a = r.send().await.unwrap();
    (a.status().as_u16(), a.text().await.unwrap_or_default())
}
pub(super) async fn until(at: &str, ok: impl Fn(&Value) -> bool) -> Value {
    for _ in 0..100 {
        let (_, s) = send(at, "GET", "/api/maps", None).await;
        if ok(&s) {
            return s;
        }
        sleep(200).await;
    }
    panic!("not in time");
}
fn s(p: &Path) -> String {
    files::text(p)
}

#[test]
fn folders_moves_and_the_street_map() {
    let data = store::testing::folder();
    task::run(async {
        let base = tempfile::tempdir().unwrap();
        let (main, other, third) = (base.path().join("Main"), base.path().join("Other"), base.path().join("Third"));
        std::fs::create_dir_all(main.join("tiles")).unwrap();
        std::fs::write(main.join("tiles/planet.pmtiles"), "MAIN-TILES").unwrap();
        std::fs::create_dir_all(main.join("search/photon_data")).unwrap();
        std::fs::write(main.join("search/photon_data/x.bin"), "db").unwrap();
        let old = json!({ "folder": s(&main), "have": { "tiles": { "version": "20261201", "bytes": 10, "at": 1 }, "search": { "version": "20261201", "bytes": 2, "at": 1 } } });
        std::fs::write(data.path().join("maps.json"), old.to_string()).unwrap();
        let (at, srv) = serve().await;
        let tiles = || ask(&at, "/api/maps/files/tiles/planet.pmtiles", &[]);

        // A maps.json of before reads as all in the main folder.
        let (_, st) = send(&at, "GET", "/api/maps", None).await;
        assert_eq!(st["folder"], s(&main));
        assert_eq!(st["folders"], json!({ "tiles": null, "osm": null, "search": null, "terrain": null }));
        assert!(st["disks"]["tiles"]["free"].as_i64().unwrap() > 0);
        assert_eq!(st["photon"]["state"], "none");
        assert_eq!(st["urls"]["search"], Value::Null);
        assert_eq!(tiles().await.1, "MAIN-TILES");

        // What isn't a full path or a piece.
        assert_eq!(send(&at, "PUT", "/api/maps", Some(json!({ "folders": { "tiles": "relative/x" } }))).await.0, 400);
        let (code, e) = send(&at, "PUT", "/api/maps", Some(json!({ "folders": { "nope": s(&other) } }))).await;
        assert_eq!((code, e["error"].as_str().unwrap()), (400, "That isn't a full path: nope."));

        // A piece set to another folder reads from there.
        let (_, st) = send(&at, "PUT", "/api/maps", Some(json!({ "folders": { "osm": s(&other) } }))).await;
        assert_eq!(
            (st["folders"]["osm"].as_str().unwrap(), &st["folders"]["tiles"]),
            (s(&other).as_str(), &Value::Null)
        );
        std::fs::create_dir_all(third.join("tiles")).unwrap();
        std::fs::write(third.join("tiles/planet.pmtiles"), "THIRD-TILES").unwrap();
        let (_, st) = send(&at, "PUT", "/api/maps", Some(json!({ "folders": { "tiles": s(&third) } }))).await;
        assert!(!st["pieces"][0]["have"].is_null(), "the street map is in that folder already");
        assert_eq!(tiles().await.1, "THIRD-TILES");
        send(&at, "PUT", "/api/maps", Some(json!({ "folders": { "tiles": null, "osm": null } }))).await;
        assert_eq!(tiles().await.1, "MAIN-TILES");
        // An empty one forgets what it had.
        let (_, st) =
            send(&at, "PUT", "/api/maps", Some(json!({ "folders": { "tiles": s(&base.path().join("Empty")) } }))).await;
        assert!(st["pieces"][0]["have"].is_null());
        assert_eq!(tiles().await.0, 404);
        send(&at, "PUT", "/api/maps", Some(json!({ "folders": { "tiles": null } }))).await;

        // The street map by ranges, with its version, and no other file.
        let r =
            client::http().get(format!("{at}/api/maps/files/tiles/planet.pmtiles")).header("range", "bytes=2-4").send();
        let r = r.await.unwrap();
        assert_eq!((r.status().as_u16(), r.headers()["content-range"].to_str().unwrap()), (206, "bytes 2-4/10"));
        assert!(r.headers().contains_key("etag"));
        assert_eq!(r.text().await.unwrap(), "IN-");
        assert_eq!(ask(&at, "/api/maps/files/tiles/planet.pmtiles", &[("range", "bytes=50-60")]).await.0, 416);
        for p in ["..%2Fmaps.json", "../../maps.json", "tiles/..%5C..%5Cx.pmtiles"] {
            assert_ne!(ask(&at, &format!("/api/maps/files/{p}"), &[]).await.0, 200, "{p}");
        }
        std::fs::create_dir_all(main.join("tiles/bad.pmtiles")).unwrap();
        assert!(ask(&at, "/api/maps/files/tiles/bad.pmtiles", &[]).await.0 >= 400);

        // A page of another site can't have tiles downloaded, or places looked up; the planner can ask.
        let site = [("sec-fetch-site", "cross-site"), ("sec-fetch-mode", "no-cors"), ("sec-fetch-dest", "image")];
        assert_eq!(ask(&at, "/api/maps/terrain/3/1/1.webp", &site).await.0, 403);
        assert_eq!(ask(&at, "/api/maps/place?q=x", &site).await.0, 403);
        let planner = [("sec-fetch-site", "cross-site"), ("origin", "http://127.0.0.1:5000")];
        assert_eq!(ask(&at, "/api/maps/terrain/19/1/1.webp", &planner).await.0, 404);
        assert_eq!(ask(&at, "/api/maps/search/api?q=x", &[]).await.0, 503, "search isn't running");

        // Moving a piece's files through the queue; the piece reads from there afterwards.
        assert_eq!(
            send(&at, "POST", "/api/maps/move", Some(json!({ "place": "tiles", "to": s(&other) }))).await.0,
            200
        );
        let st = until(&at, |x| x["folders"]["tiles"] == s(&other).as_str() && x["job"].is_null()).await;
        assert_eq!(st["moves"], json!([]));
        assert!(other.join("tiles/planet.pmtiles").exists() && !main.join("tiles/planet.pmtiles").exists());
        assert_eq!(tiles().await.1, "MAIN-TILES");
        // A new main folder with move: true takes the pieces that follow it along.
        let new_main = base.path().join("NewMain");
        send(&at, "PUT", "/api/maps", Some(json!({ "folder": s(&new_main), "move": true }))).await;
        let st =
            until(&at, |x| x["job"].is_null() && x["moves"] == json!([]) && x["folders"]["search"].is_null()).await;
        assert_eq!(st["folder"], s(&new_main));
        assert!(new_main.join("search/photon_data/x.bin").exists() && !main.join("search").exists());
        assert_eq!(st["folders"]["tiles"], s(&other));
        assert!(!st["pieces"][2]["have"].is_null(), "search is still there");
        // Kept as the file says.
        let kept: Value = serde_json::from_slice(&std::fs::read(data.path().join("maps.json")).unwrap()).unwrap();
        assert_eq!(kept["folder"], s(&new_main));
        assert_eq!(kept["rate"], json!(0));
        srv.close();
    });
}

#[test]
fn areas_are_checked() {
    let _data = store::testing::folder();
    task::run(async {
        let (at, srv) = serve().await;
        let area = |b: Value| json!({ "name": "A", "bounds": b, "maxZoom": 12 });
        let (code, e) = send(&at, "POST", "/api/maps/areas", Some(area(json!([5, 5, 1, 80])))).await;
        assert_eq!((code, e["error"].as_str().unwrap()), (400, "Those aren't an area's bounds."));
        let (code, e) = send(&at, "POST", "/api/maps/areas", Some(area(json!([5, 5, 10, 10])))).await;
        assert_eq!((code, e["error"].as_str().unwrap()), (400, "Choose a folder for map data first."));
        let (code, e) = send(&at, "POST", "/api/maps/pieces/tiles", None).await;
        assert_eq!((code, e["error"].as_str().unwrap()), (400, "Choose a folder for map data first."));
        let (code, _) = send(
            &at,
            "PUT",
            "/api/maps",
            Some(json!({ "rate": 5, "night": { "on": true, "from": 22, "to": 30 }, "paused": true })),
        )
        .await;
        let (_, st) = send(&at, "GET", "/api/maps", None).await;
        assert_eq!(
            (code, st["rate"].clone(), st["night"].clone(), st["paused"].clone()),
            (200, json!(5), json!({ "on": true, "from": 22, "to": 7 }), json!(true))
        );
        srv.close();
    });
}
