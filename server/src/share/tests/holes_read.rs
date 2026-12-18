// tests/drive-share-holes.test.ts, "what a guest must not read": the trash, closed folders however they're renamed or
// moved, what lies beside a shared file, Archmarshal's own data, the recycle bin, keys and sign-ins, the system disk,
// and where the files are on this computer.
use super::holes::*;
use super::kit::*;
use crate::base::*;
use crate::share::store::{overrides_of, remove_override, remove_share};

fn closed(g: &Got) -> bool {
    g.status != 200
}

#[test]
fn the_trash_by_any_name_though_the_whole_drive_is_shared() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("gone.txt", "deleted");
        k.put("keep.txt", "keep");
        k.put("shut/fired.txt", "closed");
        let g = guest(&k, "trash@example.org", "", "upload");
        ovr("d1", "shut", "trash@example.org", "none");
        assert_eq!(owner(&k, "delete", json!({ "items": ["gone.txt", "shut/fired.txt"] })).await, 200);
        let inside: Vec<String> = std::fs::read_dir(k.at(".trash"))
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(inside.len(), 2);
        let mut dirs: Vec<String> = [".trash", ".TRASH", "./.trash", ".trash/", "%2etrash"].map(String::from).to_vec();
        dirs.extend(short_of(k.root.path(), ".trash"));
        for dir in &dirs {
            assert!(closed(&g.list(dir).await), "list {dir}");
            for f in &inside {
                for route in ["file", "preview", "thumb", "notes"] {
                    assert!(closed(&g.get(route, &format!("{dir}/{f}")).await), "{route} {dir}");
                }
            }
            assert!(closed(&g.up("in.txt", dir, "x").await), "upload {dir}");
        }
        assert_eq!(g.up(".trash", "", "x").await.status, 403, "nor is it made a file");
        assert!(share("d1", ".trash", "trash@example.org", "").unwrap_err().message.contains("can't be shared"));
        assert_eq!(g.read("keep.txt").await.text, "keep", "the rest still answers");
        k.stop().await;
    });
}

#[test]
fn a_closed_folder_renamed_or_moved_in_drive() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("move/Private/pay.txt", "pay");
        k.put("move/other/o.txt", "o");
        k.put("move/a.txt", "a");
        let g = guest(&k, "move@example.org", "move", "view");
        ovr("d1", "move/Private", "move@example.org", "none");
        assert_eq!(g.read("Private/pay.txt").await.status, 404);
        assert_eq!(owner(&k, "rename", json!({ "dir": "move", "from": "Private", "to": "Private 2026" })).await, 200);
        assert_eq!(g.read("Private 2026/pay.txt").await.status, 404, "renamed");
        let body = json!({ "from": "move", "items": ["Private 2026"], "to": "move/other" });
        assert_eq!(owner(&k, "move", body).await, 200);
        assert_eq!(g.read("other/Private 2026/pay.txt").await.status, 404, "moved");
        assert_eq!(names(&g.list("other").await), ["o.txt"], "nor listed");
        let o = overrides_of(&json!("move@example.org")).unwrap();
        assert_eq!(o[0].rel, "move/other/Private 2026", "the override went along");
        k.stop().await;
    });
}

#[test]
fn a_closed_folder_renamed_or_moved_outside_archmarshal_or_whose_folder_above_is() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("out/Private/pay.txt", "pay");
        k.put("out/x/y.txt", "y");
        let g = guest(&k, "out@example.org", "out", "view");
        ovr("d1", "out/Private", "out@example.org", "none");
        let at = |p: &str| k.at(&format!("out/{p}"));
        std::fs::rename(at("Private"), at("Holiday")).unwrap();
        assert_eq!(g.read("Holiday/pay.txt").await.status, 404, "renamed in Explorer");
        assert_eq!(names(&g.list("").await), ["x"]);
        std::fs::rename(at("Holiday"), at("x/Holiday")).unwrap();
        assert_eq!(g.read("x/Holiday/pay.txt").await.status, 404, "moved in Explorer");
        k.put("out/Private/new.txt", "new");
        assert_eq!(g.read("Private/new.txt").await.status, 404, "a new folder under the old name is as closed");
        let gone = remove_override(&json!("d1"), &json!("out/x/Holiday"), &json!("out@example.org")).unwrap();
        assert!(gone, "the owner takes it away where the folder is now");
        assert_eq!(g.read("x/Holiday/pay.txt").await.text, "pay");
        k.stop().await;
    });
}

#[test]
fn an_upload_override_doesnt_pass_to_another_folder_under_the_old_name() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("inbox/In/a.txt", "a");
        let g = guest(&k, "inbox@example.org", "inbox", "view");
        ovr("d1", "inbox/In", "inbox@example.org", "upload");
        assert_eq!(g.up("1.txt", "In", "x").await.status, 200);
        std::fs::rename(k.at("inbox/In"), k.at("inbox/Old")).unwrap();
        k.put("inbox/In/b.txt", "b");
        assert_eq!(g.up("2.txt", "In", "x").await.status, 403);
        assert_eq!(g.up("2.txt", "Old", "x").await.status, 200);
        k.stop().await;
    });
}

#[test]
fn a_shared_file_closed_to_them_and_what_lies_beside_one() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("papers/one.txt", "one");
        k.put("papers/two-secret.txt", "two");
        let g = guest(&k, "file@example.org", "papers/one.txt", "view");
        assert_eq!(names(&g.list("").await), ["one.txt"]);
        let older = [
            "/api/list?path=papers",
            &format!("/api/list?share={}&path=papers", g.id),
            "/api/read?path=papers/one.txt",
            "/api/shares",
        ];
        for p in older {
            let r = k.get(p, &g.cookie).await;
            assert_eq!(r.status, 404, "{p}: the older routes are gone");
            assert!(!r.text.contains("secret"));
        }
        ovr("d1", "papers", "file@example.org", "none");
        for route in ["file", "preview", "notes"] {
            assert_eq!(g.get(route, "one.txt").await.status, 404, "{route}");
        }
        assert_eq!(k.get("/api/drive/state", &g.cookie).await.json["drives"], json!([]));
        k.stop().await;
    });
}

#[test]
fn archmarshals_own_data_folder_inside_whats_shared() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("pc/app/settings.json", r#"{"key":"sk-1"}"#);
        k.put("pc/app/remote.json", "{}");
        k.put("pc/app/chats/c.json", "chat");
        k.put("pc/ok/settings.json", "{}");
        let g = guest(&k, "data@example.org", "pc", "upload");
        assert_eq!(names(&g.list("").await), ["ok"]);
        for p in ["app/settings.json", "app/chats/c.json"] {
            assert_eq!(g.read(p).await.status, 404, "{p}");
        }
        assert_eq!(g.up("x.txt", "app/chats", "x").await.status, 404);
        assert_eq!(g.read("ok/settings.json").await.status, 200, "another program's settings are only files");
        assert!(share("d1", "pc/app/chats", "data@example.org", "").unwrap_err().message.contains("can't be shared"));
        k.stop().await;
    });
}

#[test]
fn the_recycle_bin_of_a_disk_shared_whole() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("$RECYCLE.BIN/S-1-5-21-1/$RABC.txt", "deleted in Explorer");
        k.put("System Volume Information/x.txt", "x");
        k.put("bin.txt", "b");
        let g = guest(&k, "bin@example.org", "", "upload");
        let seen = names(&g.list("").await);
        assert!(
            seen.contains(&"bin.txt".into()) && !seen.iter().any(|n| re!(r"(?i)recycle|volume").is_match(n)),
            "{seen:?}"
        );
        for d in ["$RECYCLE.BIN", "$Recycle.Bin", "System Volume Information"] {
            assert_eq!(g.list(d).await.status, 404, "{d}");
        }
        assert_eq!(g.read("$RECYCLE.BIN/S-1-5-21-1/$RABC.txt").await.status, 404);
        assert!(share("d1", "$RECYCLE.BIN", "bin@example.org", "").unwrap_err().message.contains("can't be shared"));
        k.stop().await;
    });
}

#[test]
fn a_folder_closed_through_one_drive_through_another_that_holds_it_too() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("nest/Private/p.txt", "p");
        k.put("nest/in/deep/q.txt", "q");
        k.put("nest/in/r.txt", "r");
        k.add_drive("d2", "Nest", &k.at("nest"));
        k.add_drive("d3", "Deep", &k.at("nest/in/deep"));
        let who = "nest@example.org";
        let cookie_ = session(who);
        let a = share("d2", "", who, "upload").unwrap().id;
        let b = share("d3", "", who, "").unwrap().id;
        let read = |id: &str, p: &str| {
            let (url, c) = (format!("/api/drive/file?drive={id}&path={p}"), cookie_.clone());
            let k = &k;
            async move { k.get(&url, &c).await.status }
        };
        assert_eq!([read(&a, "Private/p.txt").await, read(&b, "q.txt").await], [200, 200]);
        ovr("d1", "nest/Private", who, "none");
        ovr("d1", "nest/in", who, "none");
        assert_eq!([read(&a, "Private/p.txt").await, read(&a, "in/r.txt").await], [404, 404], "closed here too");
        assert_eq!(read(&b, "q.txt").await, 404, "and in a drive inside the closed folder");
        assert!(names(&k.get(&format!("/api/drive/list?drive={a}&dir="), &cookie_).await).is_empty());
        std::fs::remove_dir_all(k.at("nest/Private")).unwrap();
        k.put("nest/Private/new.txt", "n");
        assert_eq!(read(&a, "Private/new.txt").await, 404, "a new folder under the old name as well");
        ovr("d1", "nest", who, "upload");
        ovr("d2", "in", who, "view");
        let ins = overrides_of(&json!(who)).unwrap().into_iter().filter(|o| o.rel.ends_with("in")).count();
        assert_eq!(ins, 1, "one folder has one override, whichever drive it's set through");
        assert_eq!(read(&a, "in/r.txt").await, 200, "opened again through the other drive");
        k.stop().await;
    });
}

#[test]
fn a_closed_folder_with_a_percent_in_its_name_by_its_short_name_or_any_encoding() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("pct/My%20pay/p.txt", "pay");
        k.put("pct/100%25/a.txt", "a");
        k.put("pct/My pay/o.txt", "o");
        let g = guest(&k, "pct@example.org", "pct", "view");
        assert_eq!(g.read("My%20pay/p.txt").await.text, "pay", "it opens under its own name");
        assert_eq!(g.read("100%25/a.txt").await.text, "a");
        ovr("d1", "pct/My%20pay", "pct@example.org", "none");
        assert_eq!(names(&g.list("").await), ["100%25", "My pay"]);
        let mut all = vec!["My%20pay".to_string(), "MY%20PAY".into()];
        all.extend(shorts(&k.at("pct")));
        for n in all {
            let mut name = n.clone();
            for _ in 0..14 {
                assert_ne!(g.read(&format!("{name}/p.txt")).await.text, "pay", "{}", js::cut(&name, 60));
                name = js::encode(&name);
            }
        }
        assert_eq!(g.read("My pay/o.txt").await.text, "o", "another folder isn't closed with it");
        k.stop().await;
    });
}

#[test]
fn another_folder_that_took_the_name_of_the_one_shared() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("trip/a.txt", "a");
        let g = guest(&k, "trip@example.org", "trip", "view");
        std::fs::rename(k.at("trip"), k.at("trip 2026")).unwrap();
        k.put("trip/taxes.txt", "taxes");
        assert_eq!(g.read("taxes.txt").await.status, 409);
        assert_eq!(k.get("/api/drive/state", &g.cookie).await.json["drives"], json!([]));
        share("d1", "trip", "trip@example.org", "").unwrap();
        assert_eq!(g.read("taxes.txt").await.text, "taxes", "shared again by the owner, it is");
        k.put("letter.txt", "1");
        let f = guest(&k, "letter@example.org", "letter.txt", "view");
        k.put("new.txt", "2");
        std::fs::rename(k.at("new.txt"), k.at("letter.txt")).unwrap();
        assert_eq!(
            f.read("letter.txt").await.text,
            "2",
            "a shared file saved anew (a new file in its place) stays shared"
        );
        k.stop().await;
    });
}

#[test]
#[ignore = "needs ARCHMARSHAL_EXE"]
fn a_closed_folder_through_a_drawing_that_shows_its_files_named_as_a_photo() {
    use image::ImageFormat as F;
    task::run(async {
        real_pictures();
        let k = Kit::start(false).await;
        k.put("draw/shut/s.png", picture(50, 50, F::Png));
        k.put("draw/shut/s.txt", "secret");
        let g = guest(&k, "draw@example.org", "draw", "upload");
        ovr("d1", "draw/shut", "draw@example.org", "none");
        let svg = r#"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:xi="http://www.w3.org/2001/XInclude" width="50" height="50"><image xlink:href="shut/s.png" width="50" height="50"/><text y="20"><xi:include href="shut/s.txt" parse="text"/></text></svg>"#;
        for n in ["a.jpg", "b.png", "c.webp", "d.gif", "e.tiff", "f.avif"] {
            assert_eq!(g.up(n, "", svg).await.status, 200);
            assert_eq!(g.get("thumb", n).await.status, 404, "{n} isn't drawn");
        }
        // (No AVIF here: the image crate is built without its encoder.)
        for (n, f) in
            [("ok.jpg", F::Jpeg), ("ok.png", F::Png), ("ok.webp", F::WebP), ("ok.gif", F::Gif), ("ok.tiff", F::Tiff)]
        {
            k.put(&format!("draw/{n}"), picture(60, 40, f));
            assert_eq!(g.get("thumb", n).await.status, 200, "{n} still has a thumbnail");
        }
        k.stop().await;
    });
}

#[test]
fn a_closed_file_a_program_saved_anew_then_renamed() {
    task::run(async {
        let k = Kit::start(false).await;
        for (f, t) in [("pay", "v1"), ("other", "o"), ("away", "v1")] {
            k.put(&format!("saved/{f}.txt"), t);
            sleep(40).await; // (Not in the same moment.)
        }
        let g = guest(&k, "saved@example.org", "saved", "view");
        let at = |p: &str| k.at(&format!("saved/{p}"));
        for f in ["pay.txt", "away.txt"] {
            ovr("d1", &format!("saved/{f}"), "saved@example.org", "none");
        }
        // (As programs save: the old one put aside, the new one in its place.)
        std::fs::write(at("pay.tmp"), "v2").unwrap();
        std::fs::rename(at("pay.txt"), at("pay.bak")).unwrap();
        std::fs::rename(at("pay.tmp"), at("pay.txt")).unwrap();
        crate::share::store::list_overrides().unwrap(); // (What the share server does every few seconds.)
        std::fs::rename(at("pay.txt"), at("pay 2026.txt")).unwrap();
        assert_eq!(g.read("pay 2026.txt").await.status, 404, "the new one");
        assert_eq!(g.read("pay.bak").await.status, 404, "and the one put aside");
        assert_eq!(names(&g.list("").await), ["other.txt"]);
        let gone = remove_override(&json!("d1"), &json!("saved/pay 2026.txt"), &json!("saved@example.org")).unwrap();
        assert!(gone, "opened where it is now");
        assert_eq!(g.read("pay 2026.txt").await.text, "v2");
        // Renamed before anyone looked: told by when it was made, which Windows and most programs keep.
        let born = |p: &str| std::fs::metadata(at(p)).and_then(|m| m.created()).ok();
        let was = born("away.txt");
        std::fs::write(at("away.tmp"), "v2").unwrap();
        std::fs::remove_file(at("away.txt")).unwrap();
        std::fs::rename(at("away.tmp"), at("away.txt")).unwrap();
        if was.is_some() && born("away.txt") == was {
            std::fs::rename(at("away.txt"), at("away 2026.txt")).unwrap();
            assert_eq!(g.read("away 2026.txt").await.status, 404);
        }
        k.stop().await;
    });
}

#[test]
fn but_files_made_in_the_same_moment_as_a_closed_one_arent_closed_with_it() {
    task::run(async {
        let k = Kit::start(false).await;
        let mut born = std::collections::HashMap::new();
        let mut twins: Vec<String> = vec![];
        for i in 0..2000 {
            let n = format!("f{i}.txt");
            k.put(&format!("twins/{n}"), "x");
            let t = std::fs::metadata(k.at(&format!("twins/{n}"))).unwrap().created().unwrap();
            if let Some(first) = born.get(&t) {
                twins = vec![String::clone(first), n];
                break;
            }
            born.insert(t, n);
        }
        if twins.is_empty() {
            return; // (A disk that tells every two apart.)
        }
        let g = guest(&k, "twins@example.org", "twins", "view");
        ovr("d1", &format!("twins/{}", twins[0]), "twins@example.org", "none");
        assert_eq!([g.read(&twins[0]).await.status, g.read(&twins[1]).await.status], [404, 200]);
        std::fs::rename(k.at(&format!("twins/{}", twins[0])), k.at("twins/moved.txt")).unwrap();
        assert_eq!([g.read("moved.txt").await.status, g.read(&twins[1]).await.status], [404, 200]);
        eprintln!("# twins found");
        k.stop().await;
    });
}

#[test]
fn a_new_folder_under_the_name_of_one_that_was_opened_inside_a_closed_one() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("reopen/Private/Pub/ok.txt", "ok");
        let g = guest(&k, "reopen@example.org", "reopen", "view");
        ovr("d1", "reopen/Private/Pub", "reopen@example.org", "view");
        ovr("d1", "reopen/Private", "reopen@example.org", "none");
        assert_eq!(g.read("Private/Pub/ok.txt").await.status, 404, "closed means everything in it");
        std::fs::rename(k.at("reopen/Private/Pub"), k.at("reopen/Private/Old")).unwrap();
        k.put("reopen/Private/Pub/new.txt", "secret");
        for p in ["Private/Pub/new.txt", "Private/Old/ok.txt"] {
            assert_eq!(g.read(p).await.status, 404, "{p}");
        }
        k.stop().await;
    });
}

#[test]
fn where_programs_keep_keys_and_sign_ins() {
    task::run(async {
        let k = Kit::start(false).await;
        let shut = [
            ".ssh/id_x",
            ".aws/credentials",
            ".claude/.credentials.json",
            ".git-credentials",
            "proj/.env",
            "proj/.env.local",
            "AppData/Roaming/a.txt",
            "keys/id_ed25519",
            ".config/gh/hosts.yml",
            "proj/.env.example",
            "proj/.git/config",
        ];
        for p in shut.iter().chain(&["proj/environment.txt"]) {
            k.put(&format!("me/{p}"), "secret");
        }
        let g = guest(&k, "me@example.org", "me", "upload");
        for p in shut {
            assert_eq!(g.read(p).await.status, 404, "{p}");
        }
        assert_eq!(g.read("proj/environment.txt").await.status, 200);
        assert_eq!(names(&g.list("").await), ["keys", "proj"]);
        assert_eq!(g.up("a.txt", "AppData/Roaming", "x").await.status, 404);
        for rel in ["me/.ssh", "me/AppData/Roaming", "me/proj/.env"] {
            assert!(share("d1", rel, "me@example.org", "").unwrap_err().message.contains("can't be shared"), "{rel}");
        }
        k.stop().await;
    });
}

// (Drive's own refusals of the system disk — addDrive, availableDrives — are drive's tests: here, the shares.)
#[test]
fn the_disk_the_system_is_on() {
    task::run(async {
        let k = Kit::start(false).await;
        let system = crate::drive::SYSTEM_DISK.to_string();
        k.add_drive("sys", "System", std::path::Path::new(&system));
        assert!(share("sys", "", "sys@example.org", "").unwrap_err().message.contains("can't be shared"));
        // (One made a drive and shared before it couldn't be.)
        let file = k.data_file("drive-shares.json");
        let mut s: Value = std::fs::read_to_string(&file)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_else(|| json!({ "shares": [], "overrides": [] }));
        if !s["shares"].is_array() {
            s["shares"] = json!([]);
        }
        s["shares"].as_array_mut().unwrap().push(json!({
            "id": "sold", "drive": "sys", "rel": "", "email": "sys@example.org", "role": "view", "created": 1, "lastSeen": 1
        }));
        std::fs::write(&file, s.to_string()).unwrap();
        let r = k.get("/api/drive/list?drive=sold&dir=", &session("sys@example.org")).await;
        assert_eq!(r.status, 409);
        remove_share("sold").unwrap();
        k.stop().await;
    });
}

#[test]
fn where_the_files_are_on_this_computer_or_who_its_user_is() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("say/a.txt", "a");
        let g = guest(&k, "say@example.org", "say", "upload");
        let said = [
            g.up(&"n".repeat(300), "", "x").await,
            g.up(&format!("{}{}", "ok".repeat(60), "ü".repeat(100)), "", "x").await,
            g.read("nope.txt").await,
            g.list("nope").await,
            g.get("thumb", "a.txt").await,
        ];
        let root = k.root.path().file_name().unwrap().to_string_lossy().to_string();
        let data = k.data.path().file_name().unwrap().to_string_lossy().to_string();
        for r in said {
            assert!(r.status != 200 && r.status != 500, "{}", r.status);
            let leaks = re!(r"[A-Z]:\\|ENOENT").is_match(&r.text) || r.text.contains(&root) || r.text.contains(&data);
            assert!(!leaks, "{}", r.text);
        }
        k.stop().await;
    });
}
