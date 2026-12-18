// How fast a guest gets a big file through the real front (the locked program ARCHMARSHAL_EXE names, its desk here),
// alone and four at once, how quickly a film is read in ranges while another download runs, and how much memory the
// front's process takes idle and under that load. By hand, on a release build:
//   cargo build --release; ARCHMARSHAL_EXE=…\target\release\archmarshal.exe
//   cargo test --release share::tests::speed -- --ignored --nocapture
use super::kit::*;
use crate::base::*;
use crate::share::front::front_pids;
use std::io::{Read, Write};

const SIZE: u64 = 1 << 30;
const FILM: u64 = 256 << 20;

/// Sends `head` and reads the whole answer: the bytes after its head.
fn fetch(port: u16, head: &str) -> u64 {
    let mut s = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
    s.write_all(head.as_bytes()).unwrap();
    let mut buf = vec![0u8; 1 << 20];
    let (mut total, mut in_body) = (0u64, false);
    let mut first = Vec::new();
    while let Ok(n) = s.read(&mut buf) {
        if n == 0 {
            break;
        }
        if in_body {
            total += n as u64;
            continue;
        }
        first.extend_from_slice(&buf[..n]);
        if let Some(i) = first.windows(4).position(|w| w == b"\r\n\r\n") {
            in_body = true;
            total = (first.len() - i - 4) as u64;
        }
    }
    total
}
fn get(path: &str, cookie: &str, range: Option<(u64, u64)>) -> String {
    let r = range.map(|(a, b)| format!("Range: bytes={a}-{b}\r\n")).unwrap_or_default();
    format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nCookie: {cookie}\r\n{r}Connection: close\r\n\r\n")
}

#[cfg(windows)]
/// The process's memory now and at most so far, in MB.
fn memory(pid: u32) -> (usize, usize) {
    use windows::Win32::System::ProcessStatus::*;
    use windows::Win32::System::Threading::*;
    // SAFETY: a handle opened and closed here, a structure of the size given.
    unsafe {
        let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return (0, 0) };
        let mut c = PROCESS_MEMORY_COUNTERS { cb: size_of::<PROCESS_MEMORY_COUNTERS>() as u32, ..Default::default() };
        let _ = GetProcessMemoryInfo(h, &mut c, c.cb);
        let _ = windows::Win32::Foundation::CloseHandle(h);
        (c.WorkingSetSize >> 20, c.PeakWorkingSetSize >> 20)
    }
}
#[cfg(not(windows))]
fn memory(_: u32) -> (usize, usize) {
    (0, 0)
}

fn write_big(path: &std::path::Path, size: u64) {
    let chunk: Vec<u8> = (0..8 << 20).map(|i| (i % 251) as u8).collect();
    let mut f = std::fs::File::create(path).unwrap();
    for _ in 0..size / chunk.len() as u64 {
        f.write_all(&chunk).unwrap();
    }
}

#[test]
#[ignore = "measures: by hand"]
fn speed() {
    task::run(async {
        let k = Kit::start(true).await;
        std::fs::create_dir_all(k.at("big")).unwrap();
        write_big(&k.at("big/big.bin"), SIZE);
        write_big(&k.at("big/film.mp4"), FILM);
        let g = k.guest("speed@example.org", "big", "view").await;
        let pid = front_pids()[0];
        sleep(500).await;
        eprintln!("the front idle: {} MB in memory", memory(pid).0);
        let (port, file, film) = (k.port, g.at("file", "big.bin"), g.at("file", "film.mp4"));
        for at_once in [1u64, 4] {
            let (c, f) = (g.cookie.clone(), file.clone());
            let began = std::time::Instant::now();
            let got = heavy(move || {
                let all: Vec<_> = (0..at_once)
                    .map(|_| {
                        let h = get(&f, &c, None);
                        std::thread::spawn(move || fetch(port, &h))
                    })
                    .collect();
                all.into_iter().map(|t| t.join().unwrap()).sum::<u64>()
            })
            .await
            .unwrap();
            let secs = began.elapsed().as_secs_f64();
            assert_eq!(got, SIZE * at_once);
            let mbs = (got >> 20) as f64 / secs;
            eprintln!("{at_once} at once: {mbs:.0} MB/s together, the front at most {} MB", memory(pid).1);
        }
        // A film read in ranges (1 MB each, as a player seeks) while another guest downloads the big file.
        let (c, f, fl) = (g.cookie.clone(), file.clone(), film.clone());
        let took = heavy(move || {
            let h = get(&f, &c, None);
            let bg = std::thread::spawn(move || fetch(port, &h));
            std::thread::sleep(std::time::Duration::from_millis(200));
            let mut took = vec![];
            for i in 0..100u64 {
                let at = (i * 2_654_435_761) % (FILM - (1 << 20));
                let began = std::time::Instant::now();
                assert_eq!(fetch(port, &get(&fl, &c, Some((at, at + (1 << 20) - 1)))), 1 << 20);
                took.push(began.elapsed().as_secs_f64() * 1000.0);
            }
            let bg_done = bg.is_finished();
            bg.join().unwrap();
            (took, bg_done)
        })
        .await
        .unwrap();
        let (took, bg_done) = took;
        let mut sorted = took.clone();
        sorted.sort_by(f64::total_cmp);
        eprintln!(
            "a range of 1 MB while another downloads{}: {:.1} ms on average, {:.1} ms at the 95th, {:.1} ms at most",
            if bg_done { " (it ended before the last)" } else { "" },
            took.iter().sum::<f64>() / took.len() as f64,
            sorted[94],
            sorted[99]
        );
        eprintln!("the front at most {} MB, now {} MB", memory(pid).1, memory(pid).0);
        k.stop().await;
    });
}
