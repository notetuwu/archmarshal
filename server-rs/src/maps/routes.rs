// The routes the maps read from: the height map's tiles, the street map's file by ranges, and search's answers; other
// pages of this computer may read them too (it's public data). The settings' routes are in routes_settings.rs and
// routes_queue.rs.
use super::photon::photon_now;
use super::state::{dir_of, k};
use super::terrain::terrain_tile;
use super::terrain_source::MAX_ZOOM;
use crate::base::reply::{json, set, whole};
use crate::base::*;
use crate::shared::maps::PhotonState;
use crate::shared::maps::*;
use std::path::Path;

const OWN: &str = r"^https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$";
fn own(origin: &str) -> bool {
    re!(OWN).is_match(origin)
}
/// Another page of this computer (the trip planner, the map app) may read the map data.
fn allow(req: &Req, r: &mut Reply) {
    let o = req.header("origin");
    if !o.is_empty() && own(o) {
        set(r, "Access-Control-Allow-Origin", o);
        set(r, "Vary", "Origin");
        set(r, "Access-Control-Expose-Headers", "Content-Length, Content-Range, ETag");
    }
}
fn allowed(req: &Req, mut r: Reply) -> Handled {
    allow(req, &mut r);
    Ok(Some(r))
}

pub async fn handle_maps(req: &Rc<Req>) -> Handled {
    let (m, p) = (req.method().to_string(), req.path().to_string());
    if !p.starts_with("/api/maps") {
        return Ok(None);
    }
    // (Asking for a tile downloads it to the drive. A page of another site could ask for millions by naming them as
    // pictures, which a browser fetches without an Origin: it says where they're from, though.)
    if req.header("sec-fetch-site") == "cross-site" && !own(req.header("origin")) {
        return reply::reply(403, &json!({ "error": "Not for you." }));
    }
    let open = ["/api/maps/terrain/", "/api/maps/files/", "/api/maps/search/"];
    if m == "OPTIONS" && open.iter().any(|o| p.starts_with(o)) {
        let mut r = whole(204, &[], "");
        allow(req, &mut r);
        set(&mut r, "Access-Control-Allow-Headers", "Range, If-Match, If-None-Match");
        set(&mut r, "Access-Control-Allow-Methods", "GET, HEAD");
        return Ok(Some(r));
    }
    let get = m == "GET" || m == "HEAD";
    if let Some(c) = re!(r"^/api/maps/terrain/(\d{1,2})/(\d+)/(\d+)\.webp$").captures(&p).filter(|_| get) {
        let n = |i: usize| c[i].parse::<f64>().unwrap_or(f64::INFINITY);
        let (z, x, y) = (n(1), n(2), n(3));
        let Some(dir) = dir_of(MapPlace::Terrain) else {
            let r = json(404, &json!({ "error": "No folder for map data is chosen (Settings → Map data)." }));
            return allowed(req, r);
        };
        if z > MAX_ZOOM as f64 || x >= 2f64.powf(z) || y >= 2f64.powf(z) {
            return allowed(req, whole(404, &[], ""));
        }
        return match terrain_tile(&dir, z as u32, x as i64, y as i64).await {
            Ok(None) => allowed(req, whole(404, &[("Cache-Control", "public, max-age=86400")], "")),
            Ok(Some(b)) => {
                let len = b.len().to_string();
                let h = [
                    ("Content-Type", "image/webp"),
                    ("Content-Length", len.as_str()),
                    ("Cache-Control", "public, max-age=604800"),
                ];
                let body = if m == "HEAD" { vec![] } else { b.to_vec() };
                allowed(req, whole(200, &h, body))
            }
            Err(e) => allowed(req, whole(503, &[("Content-Type", "text/plain")], e.message)),
        };
    }
    if let Some(c) = re!(r"^/api/maps/files/(tiles/[\w.-]+\.pmtiles)$").captures(&p).filter(|_| get) {
        let file = dir_of(MapPlace::Tiles).map(|d| files::text(Path::new(&d).join(&c[1]))).unwrap_or_default();
        let Ok(meta) = std::fs::metadata(&file).map_err(|_| ()).and_then(|m| if m.is_file() { Ok(m) } else { Err(()) })
        else {
            return allowed(req, whole(404, &[], ""));
        };
        let version = k(|k| k.have.get(&MapPiece::Tiles).map(|h| h.version.clone())).unwrap_or_default();
        let etag = format!("\"{}-{version}\"", meta.len());
        // (Drive's own way to send a file: one that can't be read is a refusal, and it's closed when the map breaks off.)
        let h = [
            ("Content-Type", "application/octet-stream"),
            ("X-Content-Type-Options", "nosniff"),
            ("Accept-Ranges", "bytes"),
            ("ETag", etag.as_str()),
        ];
        let r = match crate::drive::try_send_file(req, &file, &h, true).await {
            Ok(r) => r,
            Err(e) => json(e.status.unwrap_or(500), &json!({ "error": "That map file can't be read right now." })),
        };
        return allowed(req, r);
    }
    // Search: Photon's answers, from the copy running on this computer.
    if let Some(c) = re!(r"^/api/maps/search/(api|reverse)$").captures(&p).filter(|_| m == "GET") {
        let now = photon_now();
        let port = if now.state == PhotonState::Running { now.port } else { None };
        let Some(port) = port else {
            return allowed(req, json(503, &json!({ "error": "Search isn't running (Settings → Map data)." })));
        };
        let q = url::form_urlencoded::Serializer::new(String::new()).extend_pairs(req.url.query_pairs()).finish();
        if js::len(&q) > 2000 {
            return allowed(req, json(400, &json!({ "error": "That search is too long." })));
        }
        let url =
            format!("http://127.0.0.1:{port}/{}{}", &c[1], if q.is_empty() { String::new() } else { format!("?{q}") });
        let got = async {
            let r = client::http().get(&url).timeout(std::time::Duration::from_secs(20)).send().await?;
            let status = r.status().as_u16();
            let kind =
                r.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("application/json").to_string();
            Res::Ok((status, kind, r.bytes().await?))
        };
        return match got.await {
            Ok((status, kind, bytes)) => {
                let len = bytes.len().to_string();
                let h = [
                    ("Content-Type", kind.as_str()),
                    ("Content-Length", len.as_str()),
                    ("X-Content-Type-Options", "nosniff"),
                    ("Cache-Control", "no-store"),
                ];
                allowed(req, whole(status, &h, bytes))
            }
            Err(e) => allowed(req, json(502, &json!({ "error": format!("Search didn't answer. {}", e.message) }))),
        };
    }
    if let Some(r) = super::routes_settings::handle(req, &m, &p).await? {
        return Ok(Some(r));
    }
    super::routes_queue::handle(req, &m, &p).await
}
