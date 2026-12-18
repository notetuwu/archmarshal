// Strata's parts that need no Strata: the pacing proxy (only HTTPS tunnels to port 443), a build got from a stand-in
// for Hugging Face (the files listed, going on where it broke off, the speed limit, a cancel), what a start says it
// downloads, and what an update offers. STRATA_DATA_DIR points at an empty folder: the real Strata is never reached.
use super::download::download_now;
use super::hf::{get_file, list_repo, quant_of};
use super::net::strata_proxy;
use crate::base::*;
use std::sync::Once;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

/// No Strata here, and no proxy of the person's: set once for all the tests.
fn no_strata() {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| {
        let empty = std::env::temp_dir().join(format!("archmarshal-no-strata-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&empty);
        // SAFETY: set once, before any test of this module reads them.
        unsafe {
            std::env::set_var("STRATA_DATA_DIR", &empty);
            for k in ["HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"] {
                std::env::remove_var(k);
            }
        }
    });
}

async fn ask(port: u16, head: &str) -> String {
    let Ok(mut s) = TcpStream::connect(("127.0.0.1", port)).await else { return String::new() };
    let _ = s.write_all(head.as_bytes()).await;
    let mut out = vec![];
    let _ = tokio::time::timeout(std::time::Duration::from_secs(3), s.read_to_end(&mut out)).await;
    String::from_utf8_lossy(&out).into_owned()
}

#[test]
fn only_https_tunnels_to_port_443() {
    no_strata();
    let data = crate::store::testing::folder();
    task::run(async {
        let at = strata_proxy().await;
        assert!(re!(r"^http://127\.0\.0\.1:\d+$").is_match(&at), "{at}");
        let port: u16 = at.rsplit(':').next().unwrap().parse().unwrap();
        let a = ask(port, "CONNECT example.com:22 HTTP/1.1\r\nHost: example.com:22\r\n\r\n").await;
        assert!(a.starts_with("HTTP/1.1 403"), "{a}");
        let a = ask(port, "GET http://example.com/ HTTP/1.1\r\nHost: example.com\r\n\r\n").await;
        assert!(a.starts_with("HTTP/1.1 403"), "{a}");
        assert_eq!(strata_proxy().await, at, "started once");
        let kept = std::fs::read_to_string(data.path().join("strata-proxy-port")).unwrap();
        assert_eq!(kept, port.to_string(), "its port is kept for next time");
    });
}

#[test]
fn a_cancelled_downloads_leftovers_arent_this_starts() {
    no_strata();
    let dir = tempfile::tempdir().unwrap();
    let models = dir.path().join("models");
    let q = models.join("q");
    std::fs::create_dir_all(&q).unwrap();
    let file = q.join("Balanced.strata.part.chunks");
    std::fs::write(&file, r#"{"total":1000,"chunk":100,"done":[[0,3]]}"#).unwrap();
    let t = js::now();
    let then = std::time::SystemTime::now() - std::time::Duration::from_secs(10);
    std::fs::File::options().write(true).open(&file).unwrap().set_modified(then).unwrap();
    let m = files::text(&models);
    assert_eq!(download_now(&m, t - 5000), None, "touched before this start");
    assert_eq!(download_now(&m, t - 20_000).map(|n| n.done), Some(300.0), "its own download shows, resumed ones too");
}

#[test]
fn what_an_update_offers() {
    let r = json!({ "control": { "status": "available", "offered": "0.1.79" }, "engine": { "status": "current" },
        "shape_engines": [{ "status": "available", "shape": "moe", "offered": "2" }, { "status": "available", "title": "Dense", "offered": "3" }] });
    assert_eq!(super::strata_newer(&r), ["build 0.1.79", "moe engine 2", "Dense engine 3"]);
}

// ---- A stand-in for Hugging Face ----------------------------------------------------------------------------------

const SIZE: usize = 3 * 1024 * 1024;
fn body() -> Vec<u8> {
    let mut b = vec![7u8; SIZE];
    for i in (0..SIZE).step_by(4096) {
        b[i] = ((i / 4096) & 255) as u8;
    }
    b
}
#[derive(Default)]
struct Seen {
    ranges: Vec<String>,
    cut_at: usize,
}
type SeenRef = std::sync::Arc<std::sync::Mutex<Seen>>;
async fn answer(mut s: TcpStream, seen: SeenRef) {
    let mut head = vec![];
    let mut buf = [0u8; 4096];
    while !head.windows(4).any(|w| w == b"\r\n\r\n") {
        match s.read(&mut buf).await {
            Ok(n @ 1..) => head.extend_from_slice(&buf[..n]),
            _ => return,
        }
    }
    let head = String::from_utf8_lossy(&head).into_owned();
    let url = head.split(' ').nth(1).unwrap_or("").to_string();
    let range = re!(r"(?i)\r\nrange: bytes=(\d+)-").captures(&head).map(|c| c[1].parse::<usize>().unwrap());
    let plain = |status: &str, text: &str| {
        format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}", text.len())
    };
    if url.starts_with("/api/models/me/Qwen4-35B-A3B-Test-GGUF/tree/main") {
        let list = json!([
            { "type": "file", "path": "README.md", "size": 900 },
            { "type": "file", "path": "Qwen4-35B-A3B-Test-Q4_K_M.gguf", "size": 36e9 },
            { "type": "file", "path": "Qwen4-35B-A3B-Test-IQ3_M.gguf", "size": 27.7e9 },
            { "type": "file", "path": "Qwen4-35B-A3B-Test-BF16.gguf", "size": 111e9 },
            { "type": "file", "path": "mmproj-Qwen4-35B-A3B-Test-BF16.gguf", "size": 0.9e9 },
            { "type": "file", "path": "mtp-Qwen4-35B-A3B-Test-Q8_0.gguf", "size": 2e9 },
            { "type": "directory", "path": "eval", "size": 0 },
        ]);
        let _ = s.write_all(plain("200 OK", &list.to_string()).as_bytes()).await;
        return;
    }
    if url.starts_with("/api/models/") {
        let _ = s.write_all(plain("401 Unauthorized", "{}").as_bytes()).await;
        return;
    }
    if !url.starts_with("/me/Qwen4-35B-A3B-Test-GGUF/resolve/main/small.gguf") {
        let _ = s.write_all(plain("404 Not Found", "").as_bytes()).await;
        return;
    }
    let from = range.unwrap_or(0);
    let cut = {
        let mut g = seen.lock().unwrap();
        g.ranges.push(range.map(|r| format!("bytes={r}-")).unwrap_or_default());
        std::mem::take(&mut g.cut_at)
    };
    let body = body();
    let part = &body[from..];
    let status = if range.is_some() { "206 Partial Content" } else { "200 OK" };
    let mut h = format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\n", part.len());
    if range.is_some() {
        h += &format!("Content-Range: bytes {from}-{}/{SIZE}\r\n", SIZE - 1);
    }
    h += "Connection: close\r\n\r\n";
    let _ = s.write_all(h.as_bytes()).await;
    // (The first time it breaks off part way, as a line that dropped.)
    let _ = s.write_all(if cut > 0 { &part[..cut] } else { part }).await;
    sleep(50).await;
}
async fn stand_in(seen: SeenRef) -> String {
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = l.local_addr().unwrap().port();
    go(async move {
        while let Ok((s, _)) = l.accept().await {
            go(answer(s, seen.clone()));
        }
    });
    format!("http://127.0.0.1:{port}")
}

#[test]
fn a_build_from_hugging_face() {
    no_strata();
    task::run(async {
        let seen = SeenRef::default();
        let base = stand_in(seen.clone()).await;
        // SAFETY: only this test reads it.
        unsafe { std::env::set_var("STRATA_HF_BASE", &base) };
        let repo = "me/Qwen4-35B-A3B-Test-GGUF";
        let files = list_repo(repo).await.unwrap();
        let quants: Vec<&str> = files.iter().map(|f| f.quant.as_str()).collect();
        assert_eq!(quants, ["IQ3_M", "Q4_K_M"], "only the model's own quantized files, smallest first");
        let e = list_repo("nobody/none").await.unwrap_err();
        assert!(e.message.contains("isn't on Hugging Face"), "{}", e.message);
        assert!(list_repo("not a repo").await.is_err(), "a name that isn't a repository is refused");
        assert_eq!(quant_of("Qwen4-35B-A3B-abliterated-Mix-31G.gguf"), "Mix-31G");
        assert_eq!(quant_of("X-Heretic-SMX4_L.gguf"), "SMX4_L");
        assert_eq!(quant_of("X-Heretic-IQ2_XXS.gguf"), "IQ2_XXS");

        let tmp = tempfile::tempdir().unwrap();
        let dest = tmp.path().join("out").join("small.gguf");
        let part = tmp.path().join("out").join("small.gguf.part");
        // Broken off at 1 MB: the part stays, and the next try asks only for the rest.
        seen.lock().unwrap().cut_at = 1024 * 1024;
        let first = get_file(repo, "small.gguf", &dest, &Signal::new(), &|| 0.0, &|_| {}).await;
        assert!(
            first.is_err() && part.exists() && !dest.exists(),
            "a download that breaks off fails, keeping its part"
        );
        let kept = std::fs::metadata(&part).unwrap().len() as usize;
        seen.lock().unwrap().ranges.clear();
        // The rest, at 1 MB a second: about two seconds.
        let began = js::now();
        let told = std::cell::Cell::new(0);
        get_file(repo, "small.gguf", &dest, &Signal::new(), &|| 1e6, &|_| told.set(told.get() + 1)).await.unwrap();
        let secs = (js::now() - began) as f64 / 1000.0;
        let left = (SIZE - kept) as f64;
        assert_eq!(seen.lock().unwrap().ranges[0], format!("bytes={kept}-"), "it goes on from where it stopped");
        assert!(std::fs::read(&dest).unwrap() == body() && !part.exists(), "the whole file is there, byte for byte");
        assert!(secs >= left / 1e6 * 0.8, "the speed limit holds: {secs} s for {} MB", left / 1e6);
        assert!(told.get() > 1, "it says how far it is meanwhile");

        // A cancel: the part stays, to go on from later.
        let dest2 = tmp.path().join("out").join("again.gguf");
        let stop = Signal::new();
        let s2 = stop.clone();
        after(600, move || s2.abort("Cancelled"));
        let cancelled = get_file(repo, "small.gguf", &dest2, &stop, &|| 1e6, &|_| {}).await;
        let part2 = tmp.path().join("out").join("again.gguf.part");
        let size = std::fs::metadata(&part2).map_or(0, |m| m.len() as usize);
        assert!(cancelled.is_err() && part2.exists() && size < SIZE && !dest2.exists(), "a cancel keeps the part");
    });
}
