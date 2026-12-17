// How fast the front sends a big file, and how much memory its process takes meanwhile: by hand, with the real locked
// program when ARCHMARSHAL_EXE names a built archmarshal.exe (else the front in this process).
//   ARCHMARSHAL_EXE=…\target\release\archmarshal.exe cargo test --release share::tests::speed -- --ignored --nocapture
use crate::base::*;
use crate::share::front::{close_front, front_pids, open_front};
use std::io::{Read, Write};

const SIZE: usize = 512 << 20;

/// Downloads /assets/big.js once: the bytes of the body.
fn download(port: u16) -> usize {
    let mut s = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
    write!(s, "GET /assets/big.js HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n").unwrap();
    let mut buf = vec![0u8; 1 << 20];
    let mut total = 0;
    while let Ok(n) = s.read(&mut buf) {
        if n == 0 {
            break;
        }
        total += n;
    }
    total
}

#[cfg(windows)]
fn memory(pid: u32) -> (usize, usize) {
    use windows::Win32::System::ProcessStatus::*;
    use windows::Win32::System::Threading::*;
    // SAFETY: a handle opened and closed here, a structure of the size given.
    unsafe {
        let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return (0, 0) };
        let mut c = PROCESS_MEMORY_COUNTERS { cb: size_of::<PROCESS_MEMORY_COUNTERS>() as u32, ..Default::default() };
        let _ = GetProcessMemoryInfo(h, &mut c, c.cb);
        let _ = windows::Win32::Foundation::CloseHandle(h);
        (c.PeakWorkingSetSize >> 20, c.PeakPagefileUsage >> 20)
    }
}
#[cfg(not(windows))]
fn memory(_: u32) -> (usize, usize) {
    (0, 0)
}

#[test]
#[ignore = "measures: by hand"]
fn speed() {
    task::run(async {
        let data = crate::store::testing::folder();
        let assets = data.path().join("dist").join("assets");
        std::fs::create_dir_all(&assets).unwrap();
        let chunk: Vec<u8> = (0..8 << 20).map(|i| (i % 251) as u8).collect();
        let mut f = std::fs::File::create(assets.join("big.js")).unwrap();
        for _ in 0..SIZE / chunk.len() {
            f.write_all(&chunk).unwrap();
        }
        drop(f);
        // SAFETY: by hand, alone.
        unsafe { std::env::set_var("PORTAL_DIST", data.path().join("dist")) };
        let exe = std::env::var("ARCHMARSHAL_EXE").ok();
        if let Some(e) = &exe {
            crate::locked::TEST_EXE.set(Some(e.into()));
        }
        let port = open_front(0, exe.is_none()).await.unwrap();
        for at_once in [1usize, 4] {
            let began = std::time::Instant::now();
            let got = heavy(move || {
                let all: Vec<_> = (0..at_once).map(|_| std::thread::spawn(move || download(port))).collect();
                all.into_iter().map(|t| t.join().unwrap()).sum::<usize>()
            })
            .await
            .unwrap();
            let secs = began.elapsed().as_secs_f64();
            assert!(got >= SIZE * at_once, "only {got} bytes");
            eprintln!("{at_once} at once: {:.0} MB/s", (got >> 20) as f64 / secs);
        }
        if let Some(pid) = front_pids().first() {
            let (peak, private) = memory(*pid);
            eprintln!("the front's process: at most {peak} MB in memory, {private} MB its own");
        }
        close_front().await;
    });
}
