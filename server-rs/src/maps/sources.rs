// Where the pieces of map data downloaded whole come from, and how the newest version of each is found (checked
// 2026-12-16). Each answers with the file to get: its address, its size and its MD5 when the source publishes them.
use super::fetch::{client, host_of};
use crate::base::*;
use crate::shared::maps::MapPiece;
use base64::Engine;
use std::time::Duration;

#[derive(Clone, Debug, Default)]
pub struct Source {
    pub url: String,
    pub version: String,
    pub size: Option<i64>,
    pub md5: Option<String>,
}

/// Where each piece goes in the map data folder.
pub fn file_of(p: MapPiece) -> &'static str {
    match p {
        // Protomaps' basemap: OpenStreetMap as vector tiles, the whole planet to zoom 15, built daily.
        MapPiece::Tiles => "tiles/planet.pmtiles",
        // OpenStreetMap's raw data, weekly: what routing and timetables are made from, later.
        MapPiece::Osm => "osm/planet.osm.pbf",
        // Photon's ready-made search database (for Photon 1.x), unpacked to search/photon_data (about 95 GB).
        MapPiece::Search => "search/photon-db.tar.bz2",
    }
}
/// Roughly how big each is (the real size is asked before it starts).
pub fn about(p: MapPiece) -> i64 {
    match p {
        MapPiece::Tiles => 140_000_000_000,
        MapPiece::Osm => 96_000_000_000,
        MapPiece::Search => 64_000_000_000,
    }
}

async fn get(url: &str, method: reqwest::Method) -> Res<reqwest::Response> {
    Ok(client().request(method, url).timeout(Duration::from_secs(30)).send().await?)
}
async fn text(url: &str) -> Res<String> {
    let r = get(url, reqwest::Method::GET).await?;
    if !r.status().is_success() {
        bail!("{} answered {}.", host_of(url), r.status().as_u16());
    }
    Ok(r.text().await?)
}
async fn head(url: &str) -> Res<reqwest::Response> {
    let r = get(url, reqwest::Method::HEAD).await?;
    if !r.status().is_success() {
        bail!("{} answered {}.", host_of(url), r.status().as_u16());
    }
    Ok(r)
}
fn length(r: &reqwest::Response) -> Option<i64> {
    r.headers().get("content-length").and_then(|v| v.to_str().ok()?.trim().parse::<i64>().ok()).filter(|n| *n != 0)
}
fn md5_in(s: &str) -> Option<String> {
    re!(r"(?i)^[0-9a-f]{32}").find(s).map(|m| m.as_str().to_string())
}

/// The newest version of a piece; or `begun`, the one a partial file is of, while the source still has it. (The street
/// map is built anew every day: a download that takes days, or only runs at night, would begin again each time.)
pub async fn newest(piece: MapPiece, begun: &str) -> Res<Source> {
    match piece {
        MapPiece::Tiles => {
            // A list of the builds kept (the last week's), newest last; the MD5 is in base64.
            let builds: Value = serde_json::from_str(&text("https://build-metadata.protomaps.dev/builds.json").await?)?;
            let mut all: Vec<&Value> = builds
                .as_array()
                .map(|a| {
                    a.iter().filter(|x| re!(r"^\d{8}\.pmtiles$").is_match(x["key"].as_str().unwrap_or(""))).collect()
                })
                .unwrap_or_default();
            all.sort_by(|a, c| a["key"].as_str().cmp(&c["key"].as_str()));
            let want = format!("{begun}.pmtiles");
            let b = all.iter().find(|x| x["key"].as_str() == Some(&want)).or(all.last());
            let Some(b) = b else { bail!("Protomaps lists no builds right now.") };
            let key = b["key"].as_str().unwrap_or("");
            let md5 = b["md5sum"]
                .as_str()
                .filter(|s| !s.is_empty())
                .map(|s| hex::encode(base64::engine::general_purpose::STANDARD.decode(s).unwrap_or_default()));
            Ok(Source {
                url: format!("https://build.protomaps.com/{key}"),
                version: key[..8].into(),
                size: b["size"].as_f64().map(|n| n as i64),
                md5,
            })
        }
        MapPiece::Osm => {
            // "latest" points at the week's dated file: that one is got, so it can't change halfway.
            if re!(r"^20\d{6}$").is_match(begun) {
                let url = format!("https://planet.openstreetmap.org/pbf/planet-{}.osm.pbf", &begun[2..]);
                let h = get(&url, reqwest::Method::HEAD).await?;
                // (Only when it says it's gone is another begun: a server that's busy is asked again later.)
                let s = h.status().as_u16();
                if h.status().is_success() {
                    let md5 = md5_in(&text(&format!("{url}.md5")).await?);
                    return Ok(Source { size: length(&h), url, version: begun.into(), md5 });
                }
                if s != 404 && s != 410 {
                    bail!("planet.openstreetmap.org answered {s}.");
                }
            }
            let r = super::fetch::manual()
                .head("https://planet.openstreetmap.org/pbf/planet-latest.osm.pbf")
                .timeout(Duration::from_secs(30))
                .send()
                .await?;
            let Some(to) = r.headers().get("location").and_then(|v| v.to_str().ok()) else {
                bail!("planet.openstreetmap.org answered {}.", r.status().as_u16());
            };
            let url = url::Url::parse("https://planet.openstreetmap.org/pbf/")?.join(to)?.to_string();
            let Some(name) = re!(r"planet-(\d{6})\.osm\.pbf").captures(&url).map(|c| c[1].to_string()) else {
                bail!("planet.openstreetmap.org pointed somewhere unexpected.");
            };
            let md5 = md5_in(&text(&format!("{url}.md5")).await?);
            let size = length(&head(&url).await?);
            Ok(Source { url, version: format!("20{name}"), size, md5 })
        }
        MapPiece::Search => {
            let url = "https://download1.graphhopper.com/public/photon-db-planet-1.0-latest.tar.bz2";
            let h = head(url).await?;
            let md5 = md5_in(&text(&format!("{url}.md5")).await.unwrap_or_default());
            let when = h
                .headers()
                .get("last-modified")
                .and_then(|v| chrono::DateTime::parse_from_rfc2822(v.to_str().ok()?).ok())
                .map_or_else(chrono::Utc::now, |t| t.with_timezone(&chrono::Utc));
            Ok(Source { url: url.into(), version: when.format("%Y%m%d").to_string(), size: length(&h), md5 })
        }
    }
}
