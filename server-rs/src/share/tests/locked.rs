// tests/drive-share-locked.test.ts: the processes kept apart (docs/sharing-security.md, "In processes of their own"):
// what answers the internet runs locked (locked/), reaches nothing but what it's handed, and can fall over without
// taking Archmarshal along. And what must never be lost or left open: the list of shares, a closed folder. The real
// locked program here (ARCHMARSHAL_EXE: a built archmarshal.exe), not a stand-in. (What the locks themselves refuse is
// locked/tests.rs, with a probe run under the same locks; the pictures' process and its thumbnails are drive's.)
use super::kit::*;
use crate::base::*;
use crate::share::front::front_pids;
use crate::share::store::{create_share, list_overrides, set_override, shares_damaged};

fn ovr(rel: &str, email: &str, role: &str) {
    set_override(&json!("d1"), &json!(rel), &json!(email), &json!(role), &Value::Null).unwrap();
}

#[test]
#[ignore = "needs drive, and ARCHMARSHAL_EXE"]
fn a_guest_through_the_real_processes() {
    task::run(async {
        let k = Kit::start(true).await;
        k.put("hol/a b.txt", "hello there");
        k.put("hol/shut/s.txt", "secret");
        let g = k.guest("g@example.org", "hol", "upload").await;
        ovr("hol/shut", "g@example.org", "none");
        let inv = crate::share::mail::send_invite(&g.id).await.unwrap().unwrap();
        let pressed = k.call("POST", &format!("/inv/{}", inv.token), Opts::default()).await;
        assert_eq!(pressed.status, 200);
        assert!(re!(r"(?s)am_share=.*am_share_device=").is_match(&pressed.header("set-cookie")));
        assert_eq!(k.call("GET", "/", Opts::default()).await.status, 200);
        assert_eq!(k.call("GET", "/api/drive/state", Opts::default()).await.status, 401);
        assert_eq!(names(&k.get(&g.list_url(""), &g.cookie).await), ["a b.txt"], "not the closed folder");
        assert_eq!(k.get(&g.at("file", "a b.txt"), &g.cookie).await.text, "hello there");
        let mut o = cookie(&g.cookie);
        o.headers.push(("range".into(), "bytes=6-".into()));
        let part = k.call("GET", &g.at("file", "a b.txt"), o).await;
        assert_eq!((part.status, part.text.as_str()), (206, "there"));
        assert_eq!(k.get(&g.at("preview", "a b.txt"), &g.cookie).await.json["text"], "hello there");
        assert_eq!(k.get(&g.at("file", "shut/s.txt"), &g.cookie).await.status, 404);
        let big: Vec<u8> = b"abcdefg".iter().copied().cycle().take(5_000_000).collect();
        let sent =
            k.call("POST", &g.up_url("film.mp4", ""), Opts { body: Some(big.clone()), ..cookie(&g.cookie) }).await;
        assert_eq!(
            (sent.status, js::text(&sent.json["name"]), sent.json["size"].as_u64()),
            (200, "film.mp4".into(), Some(5_000_000))
        );
        assert!(re!(r"^[\w-]{27}$").is_match(&js::text(&sent.json["etag"])), "its version (etag.rs)");
        assert!(std::fs::read(k.at("hol/film.mp4")).unwrap() == big, "whole, and in order");
        if cfg!(windows) {
            let zone =
                std::fs::read_to_string(format!("{}:Zone.Identifier", files::text(k.at("hol/film.mp4")))).unwrap();
            assert!(zone.contains("ZoneId=3"));
        }
        let exe = k.call("POST", &g.up_url("a.exe", ""), Opts { body: Some(b"x".to_vec()), ..cookie(&g.cookie) }).await;
        assert_eq!(exe.status, 403);
        let log = std::fs::read_to_string(k.data_file("drive-shares-files.log")).unwrap();
        assert!(re!(r"g@example\.org\topened .*a b\.txt").is_match(&log));
        let usage = crate::share::upload_usage::upload_usage();
        assert_eq!(serde_json::to_value(&usage["g@example.org"]).unwrap(), json!({ "files": 1, "bytes": 5_000_000 }));
        k.stop().await;
    });
}

#[test]
#[ignore = "needs drive, and ARCHMARSHAL_EXE"]
fn the_front_falls_over_and_is_back_on_the_same_port_a_half_upload_leaving_nothing() {
    task::run(async {
        let k = Kit::start(true).await;
        k.put("fall/a.txt", "a");
        let g = k.guest("fall@example.org", "fall", "upload").await;
        let pid = front_pids()[0];
        // (An upload half sent, held open.)
        let mut s = tokio::net::TcpStream::connect(("127.0.0.1", k.port)).await.unwrap();
        let head = format!(
            "POST {} HTTP/1.1\r\nHost: 127.0.0.1\r\nCookie: {}\r\nContent-Length: 1000000\r\n\r\n",
            g.up_url("half.bin", ""),
            g.cookie
        );
        use tokio::io::AsyncWriteExt;
        s.write_all(head.as_bytes()).await.unwrap();
        s.write_all(&vec![0u8; 300_000]).await.unwrap();
        let dir = k.at("fall");
        let has = |n: &str| std::fs::read_dir(&dir).unwrap().any(|e| e.unwrap().file_name() == n);
        assert!(until(|| has("half.bin"), 15_000).await);
        crate::share::front::front_now().unwrap().kill();
        let mut back = false;
        for _ in 0..300 {
            if k.get(&g.at("file", "a.txt"), &g.cookie).await.text == "a" {
                back = true;
                break;
            }
            sleep(50).await;
        }
        assert!(back, "answers again");
        assert_ne!(front_pids()[0], pid);
        assert!(until(|| !has("half.bin"), 15_000).await);
        k.stop().await;
    });
}

#[test]
#[ignore = "needs drive, and ARCHMARSHAL_EXE"]
fn another_folder_shared_while_a_download_runs_is_read_at_once_and_the_download_goes_on() {
    task::run(async {
        let k = Kit::start(true).await;
        let big: Vec<u8> = b"0123456789".iter().copied().cycle().take(60_000_000).collect();
        k.put("one/big.bin", &big);
        k.put("two/b.txt", "b");
        let g = k.guest("one@example.org", "one", "view").await;
        let pid = front_pids()[0];
        let mut s = tokio::net::TcpStream::connect(("127.0.0.1", k.port)).await.unwrap();
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let req = format!(
            "GET {} HTTP/1.1\r\nHost: 127.0.0.1\r\nCookie: {}\r\nConnection: close\r\n\r\n",
            g.at("file", "big.bin"),
            g.cookie
        );
        s.write_all(req.as_bytes()).await.unwrap();
        let mut first = vec![0u8; 1024];
        let n = s.read(&mut first).await.unwrap();
        assert!(n > 0);
        let h = k.guest("two@example.org", "two", "view").await;
        assert_eq!(k.get(&h.at("file", "b.txt"), &h.cookie).await.text, "b");
        // (The front reads nothing of the disk itself: the same one answers both, nothing is handed over.)
        assert_eq!(front_pids(), [pid]);
        let mut rest = vec![];
        s.read_to_end(&mut rest).await.unwrap();
        let all = [&first[..n], &rest[..]].concat();
        let body = all.windows(4).position(|w| w == b"\r\n\r\n").map(|i| all.len() - i - 4).unwrap();
        assert_eq!(body, big.len());
        k.stop().await;
    });
}

#[test]
#[ignore = "needs drive"]
fn the_list_cant_be_written_and_archmarshal_goes_on() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("ro/a.txt", "1");
        create_share(&json!("d1"), &json!("ro"), &json!("ro@example.org"), &Value::Null, &Value::Null).unwrap();
        ovr("ro/a.txt", "ro@example.org", "none");
        k.put("ro/new", "2");
        std::fs::rename(k.at("ro/new"), k.at("ro/a.txt")).unwrap();
        let tmp = k.data_file("drive-shares.json.tmp");
        std::fs::create_dir(&tmp).unwrap(); // (Nothing can be written there now.)
        crate::share::server::look_after();
        std::fs::remove_dir(&tmp).unwrap();
        assert!(!shares_damaged());
        k.stop().await;
    });
}

#[test]
#[ignore = "needs drive"]
fn the_list_damaged_opens_nothing_forgets_nothing_and_is_never_written_over() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("dmg/shut/s.txt", "secret");
        k.put("dmg/a.txt", "a");
        let g = k.guest("dmg@example.org", "dmg", "view").await;
        ovr("dmg/shut", "dmg@example.org", "none");
        let file = k.data_file("drive-shares.json");
        let kept = std::fs::read_to_string(&file).unwrap();
        let half = js::cut(&kept, js::len(&kept) / 2).to_string();
        std::fs::write(&file, &half).unwrap();
        let r = k.get(&g.at("file", "a.txt"), &g.cookie).await;
        assert_eq!(r.status, 503);
        assert!(!re!(r"Settings|drive-shares").is_match(&r.text), "a guest isn't told why");
        let e = create_share(&json!("d1"), &json!("dmg"), &json!("dmg@example.org"), &Value::Null, &Value::Null);
        assert!(e.unwrap_err().message.contains("damaged"));
        let e = set_override(&json!("d1"), &json!("dmg"), &json!("dmg@example.org"), &json!("view"), &Value::Null);
        assert!(e.unwrap_err().message.contains("damaged"));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), half);
        std::fs::write(&file, &kept).unwrap();
        assert_eq!(k.get(&g.at("file", "shut/s.txt"), &g.cookie).await.status, 404, "still closed once whole again");
        assert_eq!(k.get(&g.at("file", "a.txt"), &g.cookie).await.text, "a");
        k.stop().await;
    });
}

#[test]
#[ignore = "needs drive"]
fn a_folder_that_takes_the_name_of_a_shared_file_isnt_shared() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("Notes", "only this");
        let g = k.guest("notes@example.org", "Notes", "view").await;
        assert_eq!(k.get(&g.at("file", "Notes"), &g.cookie).await.text, "only this");
        std::fs::remove_file(k.at("Notes")).unwrap();
        k.put("Notes/private/pay.txt", "secret");
        list_overrides().unwrap();
        assert_eq!(k.get(&g.list_url("private"), &g.cookie).await.status, 409);
        assert_eq!(k.get(&g.at("file", "private/pay.txt"), &g.cookie).await.status, 409);
        assert_eq!(k.get("/api/drive/state", &g.cookie).await.json["drives"], json!([]));
        k.stop().await;
    });
}

#[test]
#[ignore = "needs drive"]
fn files_that_hold_keys_arent_shared_by_any_of_their_names() {
    task::run(async {
        let k = Kit::start(false).await;
        let shut = [
            "server.key",
            "cert.pem",
            "login.ppk",
            "pass.kdbx",
            "prod.env",
            "id_ed25519_work",
            "id_rsa.old",
            ".envrc",
            ".env.example",
            ".git/config",
            ".cargo/credentials.toml",
            ".vault-token",
            "credentials.json",
            "client_secret_1.json",
            "terraform.tfstate",
            "home.ovpn",
            "SERVER.KEY2/../server.key",
        ];
        let open = ["environment.txt", "keynotes.txt", "my secrets.docx", "identity.txt", "monkey.jpg"];
        for p in shut[..shut.len() - 1].iter().chain(open.iter()) {
            k.put(&format!("keys/{p}"), "secret");
        }
        k.put("keys/Talk.key", b"PK\x03\x04 a presentation");
        let g = k.guest("keys@example.org", "keys", "view").await;
        for p in shut {
            assert_ne!(k.get(&g.at("file", p), &g.cookie).await.status, 200, "{p}");
        }
        for p in open.iter().chain(["Talk.key"].iter()) {
            assert_eq!(k.get(&g.at("file", p), &g.cookie).await.status, 200, "{p}");
        }
        let mut want: Vec<String> = open.iter().chain(["Talk.key"].iter()).map(|s| s.to_string()).collect();
        want.sort();
        assert_eq!(names(&k.get(&g.list_url(""), &g.cookie).await), want);
        k.stop().await;
    });
}

#[test]
#[ignore = "needs ARCHMARSHAL_EXE"]
fn stopped_nothing_of_it_runs_any_more() {
    task::run(async {
        let k = Kit::start(true).await;
        let pids = front_pids();
        assert!(!pids.is_empty());
        let front = crate::share::front::front_now().unwrap();
        let port = k.port;
        k.stop().await;
        assert!(front.over.aborted(), "its process has ended");
        assert!(front_pids().is_empty());
        assert!(tokio::net::TcpStream::connect(("127.0.0.1", port)).await.is_err(), "the port is closed");
    });
}

#[test]
#[ignore = "needs ARCHMARSHAL_EXE"]
fn the_front_falls_over_and_answers_again_on_the_same_port() {
    task::run(async {
        let k = Kit::start(true).await;
        assert_eq!(k.call("GET", "/", Opts::default()).await.status, 200);
        let pid = front_pids()[0];
        crate::share::front::front_now().unwrap().kill();
        let mut back = false;
        for _ in 0..300 {
            sleep(50).await;
            if !front_pids().is_empty() && front_pids()[0] != pid {
                back = k.call("GET", "/", Opts::default()).await.status == 200;
                break;
            }
        }
        assert!(back, "answers again, from another process");
        k.stop().await;
    });
}
