// tests/drive-share-holes.test.ts, "what a guest must not add": files that act by lying there, programs and what they
// load, names that deceive, uploads into a folder that took another's name or through a share of one file, without
// Windows' mark, and over another's upload.
use super::holes::*;
use super::kit::*;
use crate::base::*;

#[test]
fn files_that_act_by_lying_there_and_names_that_deceive() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("add/.git/HEAD", "x");
        k.put("add/.vscode/settings.json", "{}");
        k.put("add/node_modules/p/i.js", "x");
        k.put("add/sub/s.txt", "s");
        let g = guest(&k, "add@example.org", "add", "upload");
        for n in [
            "desktop.ini",
            "Desktop.INI",
            "a.lnk",
            "b.URL",
            "c.scf",
            "d.library-ms",
            "CLAUDE.md",
            "agents.md",
            ".env",
            ".mcp.json",
            "photo\u{202E}gpj.exe",
            "a.theme",
            "b.themepack",
            "AGENT.md",
            "SKILL.md",
            "copilot-instructions.md",
        ] {
            assert_eq!(g.up(n, "", "x").await.status, 403, "{n:?}");
        }
        for d in [".git", ".vscode"] {
            assert_eq!(g.up("hook.txt", d, "x").await.status, 404, "{d}: it isn't there for them");
        }
        for d in ["node_modules", "node_modules/p"] {
            assert_eq!(g.up("hook.txt", d, "x").await.status, 403, "{d}");
        }
        assert_eq!(g.up("notes.md", "sub", "x").await.status, 200);
        assert_eq!(g.up("Straße (1).jpg", "sub", "x").await.status, 200);
        k.stop().await;
    });
}

#[test]
fn programs_and_code_what_they_load_from_beside_them_and_names_that_hide_their_ending() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("run/Setup.exe", "x");
        let g = guest(&k, "run@example.org", "run", "upload");
        let hidden = format!("Invoice.pdf{}.txt", " ".repeat(20));
        for n in [
            "version.dll",
            "Setup.exe.config",
            "Setup.exe.manifest",
            "Setup.exe.local",
            "python311._pth",
            "json.py",
            "package.json",
            "Makefile",
            "docker-compose.yml",
            "a.EXE",
            "a.bat",
            "a.ps1",
            "a.js",
            "a.hta",
            "a.reg",
            "a.sh",
            "lib.so.6",
            "a.rdp",
            "a.wsb",
            "a.diagcab",
            "a.iso",
            "a.vhdx",
            "a.docm",
            "a.XLSM",
            "a.iqy",
            "a.slk",
            &hidden,
        ] {
            assert_eq!(g.up(n, "", "x").await.status, 403, "{n}");
        }
        assert!(g.up("tool.exe", "", "x").await.text.contains("zip"), "and says how to send them");
        for n in [
            "photo.jpg",
            "film.mp4",
            "letter.docx",
            "sheet.xlsx",
            "code.zip",
            "notes.json",
            "Dr. Who.pdf",
            "a.b.c.txt",
            "no ending",
            "site.html",
        ] {
            assert_eq!(g.up(n, "", "x").await.status, 200, "{n}");
        }
        k.stop().await;
    });
}

#[test]
fn to_a_new_folder_that_took_the_name_of_one_they_could_upload_to() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("top2/In/a.txt", "a");
        let g = guest(&k, "top2@example.org", "top2", "view");
        share("d1", "top2/In", "top2@example.org", "upload").unwrap();
        assert_eq!(g.up("1.txt", "In", "x").await.status, 200);
        std::fs::rename(k.at("top2/In"), k.at("top2/Old")).unwrap();
        k.put("top2/In/b.txt", "b");
        assert_eq!(g.up("2.txt", "In", "x").await.status, 403);
        assert_eq!(g.read("In/b.txt").await.status, 200, "still looked at, through the folder above");
        k.stop().await;
    });
}

#[cfg(windows)]
#[test]
fn without_the_mark_windows_gives_what_comes_from_the_internet() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("mark/a.txt", "a");
        let g = guest(&k, "mark@example.org", "mark", "upload");
        assert_eq!(g.up("letter.docx", "", "x").await.status, 200);
        let zone = format!("{}:Zone.Identifier", files::text(k.at("mark/letter.docx")));
        assert!(std::fs::read_to_string(zone).unwrap().contains("ZoneId=3"));
        k.stop().await;
    });
}

#[test]
fn anything_through_a_share_of_one_file() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("top.txt", "top");
        let g = guest(&k, "onefile@example.org", "top.txt", "view");
        let e = crate::share::store::set_share_role(&g.id, &json!("upload")).unwrap_err();
        assert!(e.message.contains("only be looked at"), "{}", e.message);
        // (Even had it been kept so before.)
        let file = k.data_file("drive-shares.json");
        let mut kept: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        for s in kept["shares"].as_array_mut().unwrap() {
            if s["id"] == g.id.as_str() {
                s["role"] = json!("upload");
            }
        }
        std::fs::write(&file, kept.to_string()).unwrap();
        assert_eq!(g.up("planted.txt", "", "x").await.status, 403);
        let o = Opts { body: Some(b"x".to_vec()), ..cookie(&g.cookie) };
        assert_ne!(k.call("POST", "/api/upload?path=&name=planted.txt", o).await.status, 200);
        assert!(!k.exists("planted.txt"));
        k.stop().await;
    });
}

#[test]
fn over_anothers_file_the_same_name_at_the_same_moment_keeps_both_and_a_broken_upload_leaves_nothing() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("both/a.txt", "a");
        let g = guest(&k, "both@example.org", "both", "upload");
        let sent = futures_util::future::join_all(["A", "B", "C", "D"].map(|b| g.up("same.txt", "", b))).await;
        assert_eq!(sent.iter().map(|r| r.status).collect::<Vec<_>>(), [200, 200, 200, 200]);
        let held: Vec<String> = sent.iter().map(|r| k.read(&format!("both/{}", js::text(&r.json["name"])))).collect();
        assert_eq!(held, ["A", "B", "C", "D"]);
        {
            use tokio::io::AsyncWriteExt;
            let mut s = tokio::net::TcpStream::connect(("127.0.0.1", k.port)).await.unwrap();
            let head = format!(
                "POST /api/drive/upload?drive={}&dir=&name=half.bin HTTP/1.1\r\nHost: 127.0.0.1\r\nCookie: {}\r\nContent-Length: 1000\r\n\r\n",
                g.id, g.cookie
            );
            s.write_all(head.as_bytes()).await.unwrap();
            s.write_all(&[b'x'; 500]).await.unwrap();
            sleep(300).await;
        }
        sleep(400).await;
        let left = std::fs::read_dir(k.at("both"))
            .unwrap()
            .any(|e| e.unwrap().file_name().to_string_lossy().starts_with("half"));
        assert!(!left);
        k.stop().await;
    });
}
