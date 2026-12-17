// Strata downloads its models itself (its setup.py, over up to 16 connections at once), and has no setting for how fast.
// So its downloads go through a small proxy of this server's, on this computer only, which paces them: Strata is
// started with HTTPS_PROXY pointing here (its downloader is urllib, which follows that, its own docs say so), and every
// tunnel's bytes towards Strata share one budget, the limit in Settings → Local models → Strata. The limit is read
// for every piece that passes, so a change applies to the download under way. With no limit the bytes just pass, and
// are counted: how fast the download really goes, second by second.
//
// Only CONNECT (an HTTPS tunnel: the TLS stays between Strata and the server, nothing here reads it) to port 443, and
// only from this computer. Not used when the person set a proxy of their own (HTTPS_PROXY): theirs stays in charge.
// The port is kept in the data folder and taken again when this server starts again (after an update): Strata's
// download, which goes on meanwhile, retries its connections for minutes and finds it there.
use crate::base::task::{Shared, shared};
use crate::base::*;
use crate::store::{data, read_settings};
use std::cell::{Cell, RefCell};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

thread_local! {
    /// The port it listens on (0: not yet), and its start under way.
    static PORT: Cell<u16> = const { Cell::new(0) };
    static STARTING: RefCell<Option<Shared<u16>>> = const { RefCell::new(None) };
    /// Bytes in the last seconds, for the speed: [second, bytes].
    static SECONDS: RefCell<Vec<(i64, f64)>> = const { RefCell::new(vec![]) };
    /// When the next piece may pass, for all tunnels together (ms).
    static NEXT: Cell<f64> = const { Cell::new(0.0) };
}

/// The limit in bytes a second (0: none).
pub fn limit_bytes() -> f64 {
    read_settings().ai.strata_rate.max(0.0) * 1e6
}
/// The person's own proxy, which Strata then uses as it always did.
pub fn own_proxy() -> bool {
    ["HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"]
        .iter()
        .any(|k| std::env::var_os(k).is_some_and(|v| !v.is_empty()))
}

fn count(n: usize) {
    let sec = js::now() / 1000;
    SECONDS.with_borrow_mut(|s| {
        match s.last_mut() {
            Some(last) if last.0 == sec => last.1 += n as f64,
            _ => s.push((sec, n as f64)),
        }
        let old = s.iter().take_while(|(at, _)| *at < sec - 30).count();
        s.drain(..old);
    });
}
/// How fast bytes came through in the last few seconds (bytes a second), and whether any came at all in the last 30.
pub fn proxy_rate() -> (f64, bool) {
    let (sec, span) = (js::now() / 1000, 8);
    SECONDS.with_borrow(|s| {
        // (The second under way is left out: it has only begun.)
        let sum: f64 = s.iter().filter(|(at, _)| *at < sec && *at >= sec - span).map(|(_, b)| b).sum();
        (sum / span as f64, s.iter().any(|(at, _)| *at >= sec - 30))
    })
}

/// A piece came from the server: how long its tunnel waits before reading on, for all tunnels together to stay under
/// the limit. One clock for all: each piece takes its share of time after the ones before it. Up to a quarter second
/// may be borrowed, so a burst isn't cut into slivers.
fn delay_for(bytes: usize) -> f64 {
    let (limit, now) = (limit_bytes(), js::now() as f64);
    if limit == 0.0 {
        NEXT.set(0.0);
        return 0.0;
    }
    let next = NEXT.get().max(now - 250.0) + bytes as f64 / limit * 1000.0;
    NEXT.set(next);
    (next - now).max(0.0)
}

const FORBIDDEN: &[u8] = b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n";
async fn tunnel(mut client: TcpStream, head: Vec<u8>) {
    let text: String = head.iter().map(|&b| b as char).collect();
    let Some(m) = re!(r"^CONNECT ([A-Za-z0-9.\-]{1,253}):(\d{1,5}) HTTP/1\.[01]\r\n").captures(&text) else {
        return refuse(client, FORBIDDEN).await;
    };
    if &m[2] != "443" {
        return refuse(client, FORBIDDEN).await;
    }
    let start = head.windows(4).position(|w| w == b"\r\n\r\n").map_or(head.len(), |i| i + 4);
    let rest = &head[start..];
    let Ok(server) = TcpStream::connect((&m[1], 443)).await else {
        return refuse(client, b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n").await;
    };
    let _ = server.set_nodelay(true);
    let (mut from, mut to) = server.into_split();
    if client.write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n").await.is_err()
        || (!rest.is_empty() && to.write_all(rest).await.is_err())
    {
        return;
    }
    let (mut c_in, mut c_out) = client.into_split();
    // Towards the server: as it comes; once Strata is through sending, the server is told so.
    let up = async move {
        let mut buf = vec![0u8; 16 << 10];
        while let Ok(n @ 1..) = c_in.read(&mut buf).await {
            if to.write_all(&buf[..n]).await.is_err() {
                break;
            }
        }
        let _ = to.shutdown().await;
        std::future::pending::<()>().await;
    };
    // Towards Strata: counted, paced, and held while Strata reads slower than it comes.
    let down = async move {
        let mut buf = vec![0u8; 64 << 10];
        while let Ok(n @ 1..) = from.read(&mut buf).await {
            count(n);
            let wait = delay_for(n);
            let until = tokio::time::Instant::now() + Duration::from_millis(wait as u64);
            if c_out.write_all(&buf[..n]).await.is_err() {
                break;
            }
            if wait >= 5.0 {
                tokio::time::sleep_until(until).await;
            }
        }
    };
    tokio::select! { () = up => {}, () = down => {} }
}
async fn refuse(mut client: TcpStream, answer: &[u8]) {
    let _ = client.write_all(answer).await;
    let _ = client.shutdown().await;
}
/// Reads a request's head (up to its blank line), within 30 seconds and 8 KB.
async fn head_of(client: &mut TcpStream) -> Option<Vec<u8>> {
    let mut head = Vec::new();
    let read = async {
        let mut buf = [0u8; 4096];
        loop {
            let n = client.read(&mut buf).await.ok().filter(|n| *n > 0)?;
            head.extend_from_slice(&buf[..n]);
            if head.windows(4).any(|w| w == b"\r\n\r\n") {
                return Some(());
            }
            if head.len() > 8192 {
                return None;
            }
        }
    };
    tokio::time::timeout(Duration::from_secs(30), read).await.ok().flatten()?;
    Some(head)
}

/// Starts the proxy (once) and answers its address; "" when it can't be started or the person has a proxy of their own.
pub async fn strata_proxy() -> String {
    if own_proxy() {
        return String::new();
    }
    if PORT.get() != 0 {
        return format!("http://127.0.0.1:{}", PORT.get());
    }
    let job = STARTING.with_borrow_mut(|s| s.get_or_insert_with(|| shared(start())).clone());
    let port = job.await;
    STARTING.set(None);
    if port == 0 { String::new() } else { format!("http://127.0.0.1:{port}") }
}
async fn start() -> u16 {
    let file = data().join("strata-proxy-port");
    let want = std::fs::read_to_string(&file).ok().and_then(|t| t.trim().parse::<u16>().ok()).unwrap_or(0);
    let listener = match TcpListener::bind(("127.0.0.1", want)).await {
        Ok(l) => l,
        Err(_) => match TcpListener::bind(("127.0.0.1", 0)).await {
            Ok(l) => l,
            Err(_) => return 0,
        },
    };
    let Ok(port) = listener.local_addr().map(|a| a.port()) else { return 0 };
    go(async move {
        loop {
            let Ok((mut client, peer)) = listener.accept().await else {
                sleep(20).await;
                continue;
            };
            // (Only this computer: it listens on 127.0.0.1 alone, and says so again here.)
            if !peer.ip().is_loopback() {
                continue;
            }
            go(async move {
                if let Some(head) = head_of(&mut client).await {
                    tunnel(client, head).await;
                }
            });
        }
    });
    PORT.set(port);
    let _ = std::fs::create_dir_all(data());
    let _ = std::fs::write(&file, port.to_string());
    port
}
