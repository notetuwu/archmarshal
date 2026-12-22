// What an app's folder in a drive says of it (archmarshal-app.json), and reading a drive's files, whether the drive is
// this computer's or shared by somebody.
use super::known::Place;
use crate::base::*;
use crate::drive::{ask_file, ask_json, drive_of, remote_of, resolve};
use futures_util::{Stream, StreamExt};
use serde::Serialize;

pub const FILE: &str = "archmarshal-app.json";
/// A package at most this large.
pub const SIZE_MAX: u64 = 2 << 30;

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Package {
    /// The app's id, as its manifest says it once it runs.
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub icon: String,
    /// Where it answers once it runs: an address of this computer.
    pub url: String,
    /// The command that starts it, in its folder: a program of the package, and what it's given.
    pub start: String,
    /// The zip beside this file, its size, and its SHA-256.
    pub file: String,
    pub size: u64,
    pub sha256: String,
}

pub fn clean_package(v: &Value) -> Option<Package> {
    let str = |k: &str, max: usize| js::cut(js::trim(v[k].as_str().unwrap_or("")), max).to_string();
    let p = Package {
        id: str("id", 30),
        name: str("name", 60),
        version: str("version", 30),
        description: str("description", 300),
        icon: str("icon", 40),
        url: str("url", 100).trim_end_matches('/').into(),
        start: str("start", 500),
        file: str("file", 200),
        size: v["size"].as_u64().unwrap_or(0),
        sha256: str("sha256", 64).to_lowercase(),
    };
    let ok = re!(r"^[a-z][a-z0-9_]{0,23}$").is_match(&p.id)
        && !p.name.is_empty()
        && re!(r"^\d+(\.\d+){0,2}$").is_match(&p.version)
        && re!(r"^http://(127\.0\.0\.1|localhost):\d{2,5}$").is_match(&p.url)
        && re!(r#"^[^\x00-\x1f&|<>^%`$;]+$"#).is_match(&p.start)
        && re!(r#"^[^\\/:*?"<>|\x00-\x1f]+\.zip$"#).is_match(&p.file)
        && (1..=SIZE_MAX).contains(&p.size)
        && re!(r"^[0-9a-f]{64}$").is_match(&p.sha256);
    ok.then_some(p)
}
/// The program the start command names: its first word, or what's in quotes.
pub fn program_of(start: &str) -> String {
    let m = re!(r#"^(?:"([^"]+)"|(\S+))"#).captures(start);
    m.and_then(|m| m.get(1).or(m.get(2)).map(|x| x.as_str().replace('\\', "/"))).unwrap_or_default()
}
/// The start command with its program's whole path (a shell may not look for programs in the folder it's in).
pub fn command_in(dir: &std::path::Path, start: &str) -> String {
    let given = re!(r#"^(?:"[^"]+"|\S+)"#).replace(start, "");
    format!("\"{}\"{given}", files::text(dir.join(program_of(start).replace('/', std::path::MAIN_SEPARATOR_STR))))
}

pub fn under(rel: &str, name: &str) -> String {
    if rel.is_empty() { name.into() } else { format!("{rel}/{name}") }
}
/// A file of a drive, as it comes.
pub async fn open(drive: &str, rel: &str) -> Res<std::pin::Pin<Box<dyn Stream<Item = Res<bytes::Bytes>>>>> {
    if let Some(r) = remote_of(drive) {
        return Ok(Box::pin(ask_file(&r, rel).await?.bytes_stream().map(|b| b.map_err(Into::into))));
    }
    let f = tokio::fs::File::open(resolve(&drive_of(drive)?.path, rel)?).await?;
    Ok(Box::pin(tokio_util::io::ReaderStream::with_capacity(f, 256 << 10).map(|b| b.map_err(Into::into))))
}
/// The folders of a drive's folder, by name.
pub async fn folders(drive: &str, rel: &str) -> Res<Vec<String>> {
    if let Some(r) = remote_of(drive) {
        let v = ask_json(&r, "/children", &[("dir", rel)]).await?;
        let all = v["children"].as_array().into_iter().flatten();
        return Ok(all.filter_map(|c| c["name"].as_str().map(str::to_string)).collect());
    }
    let all = crate::drive::list(&drive_of(drive)?.path, rel, crate::drive::ListOpts::default()).await?;
    Ok(all.into_iter().filter(|e| e.dir).map(|e| e.name).collect())
}
/// What a folder says of its app; an error when it holds none.
pub async fn read_package(at: &Place) -> Res<Package> {
    let mut from = open(&at.drive, &under(&at.rel, FILE)).await?;
    let mut all = vec![];
    while let Some(b) = from.next().await {
        all.extend_from_slice(&b?);
        if all.len() > 64 << 10 {
            bail!("The app's description is too large.");
        }
    }
    // (Some editors put a mark in front of a text.)
    let text = all.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&all);
    let v: Value = serde_json::from_slice(text).unwrap_or(Value::Null);
    clean_package(&v)
        .ok_or_else(|| fail!(400; "{FILE} in that folder doesn't describe an app Archmarshal can install."))
}
