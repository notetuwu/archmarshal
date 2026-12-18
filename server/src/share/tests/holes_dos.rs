// tests/drive-share-holes.test.ts, "what nobody can do to the computer": end the program with a file it can't read,
// leave files open, fill its memory, its log or its disk, keep it busy with crafted documents, pictures or big folders,
// hold every connection, or count as many visitors from one IPv6 connection.
use super::guest_drive::make_zip;
use super::holes::*;
use super::kit::*;
use crate::base::*;
use crate::share::limits::{client_of, keys_kept, note};
use crate::share::tries::reset_tries;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

#[test]
fn end_the_program_with_a_file_that_cant_be_read() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("locked/a.txt", "a");
        k.put("locked/b.txt", "b");
        let g = guest(&k, "locked@example.org", "locked", "view");
        let file = files::text(k.at("locked/a.txt"));
        let me = std::env::var("USERNAME").unwrap_or_default();
        let icacls = |a: &[&str]| std::process::Command::new("icacls").arg(&file).args(a).output().unwrap();
        #[cfg(windows)]
        icacls(&["/deny", &format!("{me}:(RD)")]);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0)).unwrap();
        }
        let r = g.read("a.txt").await;
        #[cfg(windows)]
        icacls(&["/remove:d", &me]);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o600)).unwrap();
        }
        let _ = (&icacls, &me);
        assert_eq!(r.status, 403);
        sleep(100).await;
        assert_eq!(g.read("b.txt").await.text, "b", "still running");
        k.stop().await;
    });
}

/// Whether anything (this process included) still has `file` open: on Windows, opened alone it fails while it is.
#[cfg(windows)]
fn open_elsewhere(file: &std::path::Path) -> bool {
    use std::os::windows::fs::OpenOptionsExt;
    std::fs::OpenOptions::new().read(true).share_mode(0).open(file).is_err()
}

#[cfg(windows)]
#[test]
fn leave_files_open_by_breaking_downloads_off() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("big/big.bin", vec![0u8; 20_000_000]);
        let g = guest(&k, "big@example.org", "big", "view");
        let ask = format!(
            "GET {} HTTP/1.1\r\nHost: 127.0.0.1\r\nCookie: {}\r\n\r\n",
            format!("/api/drive/file?drive={}&path=big.bin", g.id),
            g.cookie
        );
        for _ in 0..10 {
            let mut s = tokio::net::TcpStream::connect(("127.0.0.1", k.port)).await.unwrap();
            s.write_all(ask.as_bytes()).await.unwrap();
            let mut buf = [0u8; 4096];
            assert!(s.read(&mut buf).await.unwrap() > 0);
            assert!(open_elsewhere(&k.at("big/big.bin")), "(it was open while it was sent)");
        }
        sleep(500).await;
        assert!(!open_elsewhere(&k.at("big/big.bin")), "every one closed");
        k.stop().await;
    });
}

#[test]
fn fill_the_memory_with_addresses() {
    task::run(async {
        let k = Kit::start(false).await;
        let before = keys_kept();
        let ask = |email: String| {
            let o = Opts { body: Some(json!({ "email": email }).to_string().into_bytes()), ..Default::default() };
            let k = &k;
            async move { k.call("POST", "/request-code", o).await.status }
        };
        for i in 0..60 {
            assert_eq!(ask(format!("{i}{}@example.org", "x".repeat(60_000))).await, 403);
        }
        for i in 0..60 {
            ask(format!("n{i}@example.org")).await;
        }
        let kept = keys_kept() - before;
        assert!(kept <= 25, "{kept} kept: only those within the visitor's own limit");
        for i in 0..60_000 {
            note(&format!("t:{i}"));
        }
        assert!(keys_kept() <= 50_000);
        k.stop().await;
    });
}

#[test]
#[ignore = "needs ARCHMARSHAL_EXE"]
fn thumbnails_are_logged_too() {
    task::run(async {
        real_pictures();
        let k = Kit::start(false).await;
        k.put("log/pic.png", picture(40, 40, image::ImageFormat::Png));
        let g = guest(&k, "log@example.org", "log", "view");
        assert_eq!(g.get("thumb", "pic.png").await.status, 200);
        let log = std::fs::read_to_string(k.data_file("drive-shares.log")).unwrap();
        assert!(re!(r"log@example\.org\tGET /api/drive/thumb\S*pic\.png").is_match(&log), "thumbnails are logged too");
        k.stop().await;
    });
}

#[test]
fn push_what_they_opened_out_of_the_log_or_the_owners_history_out_of_the_activity() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("log/a.txt", "a");
        let g = guest(&k, "log@example.org", "log", "view");
        let lines = || -> Vec<String> {
            let t = std::fs::read_to_string(k.data_file("drive-shares-files.log")).unwrap_or_default();
            t.lines().filter(|l| l.contains("log@example.org")).map(str::to_string).collect()
        };
        for p in ["a.txt", "./a.txt", "a.txt", ".//a.txt"] {
            assert_eq!(g.read(p).await.status, 200, "{p}");
        }
        g.read("nope.txt").await;
        assert_eq!(lines().len(), 1, "one line, however often and however it's asked for");
        assert!(re!(r"opened \S+ a\.txt$").is_match(&lines()[0]), "{}", lines()[0]);
        let file = k.data_file("drive-activity.json");
        let ev = |i: i64, who: &str| json!({ "at": i, "drive": "d1", "rel": format!("f{i}"), "who": who, "what": "upload", "detail": "" });
        let mut all = vec![ev(0, "me")];
        all.extend((0..10_000).map(|i| ev(i + 1, "guest:log@example.org")));
        std::fs::write(&file, Value::Array(all).to_string()).unwrap();
        crate::drive::record_activity(crate::drive::NewEvent {
            drive: "d1".into(),
            rel: "new.txt".into(),
            who: Some("guest:log@example.org".into()),
            what: "upload".into(),
            detail: None,
        });
        let left: Vec<Value> = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(left.len(), 10_001);
        assert_eq!(left[0]["who"], "me");
        assert_eq!(left[1]["at"], 2, "the oldest guest's went");
        assert_eq!(left.last().unwrap()["rel"], "new.txt");
        k.stop().await;
    });
}

#[test]
fn hold_it_up_with_a_name_thats_taken_thousands_of_times() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("taken/a.txt", "");
        let dir = k.at("taken");
        for i in (2..=4000).filter(|&i| i != 3500) {
            std::fs::write(dir.join(format!("A ({i}).txt")), "").unwrap();
        }
        let began = std::time::Instant::now();
        let free = crate::drive::unique_name(&files::text(&dir), "a.txt");
        let took = began.elapsed().as_millis();
        assert_eq!(free, if cfg!(windows) { "a (3500).txt" } else { "a (2).txt" });
        eprintln!("# a free name took {took} ms");
        assert!(took < 100, "{took} ms");
        k.stop().await;
    });
}

fn logs_size(k: &Kit) -> u64 {
    std::fs::read_dir(k.data.path())
        .unwrap()
        .filter_map(Result::ok)
        .filter(|e| e.file_name().to_string_lossy().contains(".log"))
        .map(|e| e.metadata().map_or(0, |m| m.len()))
        .sum()
}

#[test]
fn fill_the_disk_with_the_log() {
    task::run(async {
        let k = Kit::start(false).await;
        let a = logs_size(&k);
        for _ in 0..20 {
            k.call("GET", &format!("/x?{}", "q".repeat(14_000)), Opts::default()).await;
        }
        assert!(logs_size(&k) - a < 20 * 600, "a line is short");
        for _ in 0..600 {
            note("req:127.0.0.1");
        }
        let b = logs_size(&k);
        for _ in 0..50 {
            assert_eq!(k.call("GET", "/x", Opts::default()).await.status, 429);
        }
        assert_eq!(logs_size(&k), b, "past the limit nothing is written");
        let file = k.data_file("drive-shares-visitors.log");
        std::fs::write(&file, vec![0u8; 6_000_000]).unwrap();
        reset_tries();
        k.call("GET", "/x", Opts::default()).await;
        assert!(std::fs::metadata(&file).unwrap().len() < 1000, "and a full one is put aside");
        k.stop().await;
    });
}

#[test]
fn keep_it_busy_with_a_crafted_document() {
    task::run(async {
        let k = Kit::start(false).await;
        let n = 500_000;
        k.put("evil/a.txt", "a");
        let g = guest(&k, "evil@example.org", "evil", "view");
        let cells = format!(r#"<c r="A1">{}</c>"#, "<v>".repeat(800)).repeat(190);
        let evil: Vec<(&str, Vec<(&str, String)>)> = vec![
            (
                "strings.xlsx",
                vec![
                    ("xl/sharedStrings.xml", format!("<si>{}</si>", "<".repeat(n))),
                    ("xl/worksheets/sheet1.xml", r#"<row><c t="s"><v>0</v></c></row>"#.into()),
                ],
            ),
            ("cells.xlsx", vec![("xl/worksheets/sheet1.xml", format!("<row>{cells}</row>"))]),
            (
                "book.xlsx",
                vec![
                    ("xl/workbook.xml", r#"<sheet name=""#.repeat(n / 13)),
                    ("xl/worksheets/sheet1.xml", "<row/>".into()),
                ],
            ),
            ("runs.docx", vec![("word/document.xml", format!("<w:p>{}</w:p>", "<w:t ".repeat(n / 5)))]),
            ("open.odt", vec![("content.xml", format!("<text:p>{}</text:p>", "<text:s ".repeat(n / 8)))]),
            ("slide.pptx", vec![("ppt/slides/slide1.xml", format!("<a:p>{}</a:p>", "<a:t>".repeat(n / 5)))]),
            (
                "big.docx",
                vec![("word/document.xml", "<w:p><w:r><w:t>a &#99999999; &#1114112; b</w:t></w:r></w:p>".into())],
            ),
        ];
        for (name, parts) in evil {
            let parts: Vec<(&str, &str)> = parts.iter().map(|(a, b)| (*a, b.as_str())).collect();
            k.put(&format!("evil/{name}"), make_zip(&parts));
            let began = std::time::Instant::now();
            let r = g.get("preview", name).await;
            let took = began.elapsed().as_millis();
            assert_eq!(r.status, 200, "{name}");
            assert!(took < 1000, "{name} took {took} ms");
        }
        k.stop().await;
    });
}

#[test]
#[ignore = "needs ARCHMARSHAL_EXE"]
fn make_it_unpack_a_picture_too_large_for_it() {
    task::run(async {
        real_pictures();
        let k = Kit::start(false).await;
        // (A PNG that says it's 60000 × 60000: only its head is looked at.)
        let mut png = picture(8, 8, image::ImageFormat::Png);
        png[16..20].copy_from_slice(&60_000u32.to_be_bytes());
        png[20..24].copy_from_slice(&60_000u32.to_be_bytes());
        let mut crc = flate2::Crc::new();
        crc.update(&png[12..29]);
        png[29..33].copy_from_slice(&crc.sum().to_be_bytes());
        assert!(60_000u64.pow(2) > crate::drive::PIXELS_MAX);
        k.put("pics/bomb.png", png);
        k.put("pics/ok.png", picture(800, 600, image::ImageFormat::Png));
        let g = guest(&k, "pics@example.org", "pics", "view");
        assert_eq!(g.get("thumb", "bomb.png").await.status, 404);
        assert_eq!(g.get("thumb", "ok.png").await.status, 200);
        let half = std::fs::read_dir(k.data_file("drive-thumbs"))
            .map(|d| d.filter_map(Result::ok).any(|e| e.file_name().to_string_lossy().ends_with(".tmp")))
            .unwrap_or(false);
        assert!(!half, "nothing half-made is left");
        k.stop().await;
    });
}

#[test]
fn hold_everything_up_with_a_folder_of_thousands_of_files() {
    task::run(async {
        let k = Kit::start(false).await;
        for i in 0..3000 {
            k.put(&format!("many/f{i}.txt"), "x");
        }
        let g = guest(&k, "many@example.org", "many", "view");
        ovr("d1", "many/f7.txt", "many@example.org", "none");
        let worst = Rc::new(std::cell::Cell::new(0i64));
        let last = Rc::new(std::cell::Cell::new(js::now()));
        let (w, l) = (worst.clone(), last.clone());
        let tick = every(5, move || {
            let now = js::now();
            w.set(w.get().max(now - l.get()));
            l.set(now);
        });
        let all = futures_util::future::join_all((0..12).map(|_| g.list(""))).await;
        tick.stop();
        assert!(
            all.iter().all(|r| r.json["entries"].as_array().map_or(0, Vec::len) == 2999),
            "each whole, but for the closed one"
        );
        eprintln!("# held up {} ms at most", worst.get());
        assert!(worst.get() < 400, "held up {} ms", worst.get());
        k.stop().await;
    });
}

/// GET / as a plain request (no X-Forwarded-For, unless `from`): its status, 0 when nothing answers.
async fn status(port: u16, from: Option<&str>) -> u16 {
    let mut r = reqwest::Client::new().get(format!("http://127.0.0.1:{port}/"));
    if let Some(f) = from {
        r = r.header("x-forwarded-for", f);
    }
    r.send().await.map_or(0, |r| r.status().as_u16())
}

#[test]
fn hold_every_connection_with_requests_that_never_finish() {
    task::run(async {
        let k = Kit::start(false).await;
        let mut socks = vec![];
        for _ in 0..300 {
            let mut s = tokio::net::TcpStream::connect(("127.0.0.1", k.port)).await.unwrap();
            let _ =
                s.write_all(b"POST /request-code HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 1000\r\n\r\n{").await;
            socks.push(s);
        }
        // (Each counts until a second after it's refused: looked at as soon as they're all in, however busy the
        // computer is with other tests.)
        let mut held = false;
        for _ in 0..16 {
            sleep(50).await;
            held = status(k.port, None).await == 429;
            if held {
                break;
            }
        }
        assert!(held, "one visitor has only so many at once");
        assert_eq!(status(k.port, Some("203.0.113.9")).await, 200, "everyone else gets in meanwhile");
        // (Refused before their bodies came, they are cut a second later: listen.rs.)
        sleep(1500).await;
        let ended = futures_util::future::join_all(socks.iter_mut().map(|s| async move {
            let mut buf = vec![];
            matches!(tokio::time::timeout(std::time::Duration::from_millis(200), s.read_to_end(&mut buf)).await, Ok(_))
        }))
        .await;
        assert_eq!(ended.iter().filter(|e| !**e).count(), 0, "they're ended");
        assert_eq!(status(k.port, None).await, 200);
        k.stop().await;
    });
}

#[test]
fn count_as_many_visitors_from_one_ipv6_connection() {
    let of = |ip: &str| client_of(Some("127.0.0.1:1".parse().unwrap()), ip);
    assert_eq!(of("2001:db8:1:2:3:4:5:6"), of("2001:db8:1:2::9"));
    assert_eq!(of("2001:0db8:0001:0002:ffff::1"), of("2001:db8:1:2::9"));
    assert_ne!(of("2001:db8:1:3::9"), of("2001:db8:1:2::9"));
    assert_ne!(of("2001:db8::9"), of("2001:db8:1:2::9"));
    assert_eq!(of("::ffff:203.0.113.7"), of("203.0.113.7"));
    assert_ne!(of("203.0.113.7"), of("203.0.113.8"));
}
