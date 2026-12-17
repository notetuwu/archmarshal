// What's kept from the model, however a path to it is written.
use super::*;

fn scope(folder: &str, extra: Option<&str>) -> Scope {
    let extras: Vec<ScopeFolder> =
        extra.map(|p| ScopeFolder { path: p.into(), name: "other".into() }).into_iter().collect();
    let mut roots = vec![folder.to_string()];
    roots.extend(extras.iter().map(|e| e.path.clone()));
    let hide = DEFAULT_HIDE.iter().map(|s| s.to_string()).collect();
    Scope { folder: folder.into(), extras, hide, roots }
}

#[cfg(windows)]
mod windows {
    use super::*;
    const F: &str = r"C:\work\proj";
    const O: &str = r"D:\shared\other";

    #[test]
    fn the_plain_ones() {
        let s = scope(F, Some(O));
        for yes in [".env", r"C:\work\proj\.env", "sub/.env.local", "keys/server.pem", "id_rsa", "data/backups/x.json"]
        {
            assert!(hidden(&s, yes), "{yes}");
        }
        for no in ["src/main.rs", "env.txt", r"C:\elsewhere\.env", "..\\.env", "data/backup.json", ""] {
            assert!(!hidden(&s, no), "{no}");
        }
        assert!(hidden(&s, r"D:\shared\other\app.db"));
        assert!(!hidden(&Scope { hide: vec![], ..s.clone() }, ".env"));
    }
    #[test]
    fn odd_spellings_of_the_same_file() {
        let s = scope(F, None);
        for yes in [
            r"c:\WORK\Proj\.ENV",
            "C:/work/proj/.env",
            r"C:\work/proj\sub\..\.env",
            "/c/work/proj/.env",
            r"\work\proj\.env",
            "C:.env",
            r"\\?\C:\work\proj\.env",
            r"\\.\C:\work\proj\.env",
            "//?/C:/work/proj/.env",
            r"C:\work\proj\secret.key.",
            r"C:\work\proj\secret.key . .",
            r"C:\work\proj\secret.key:hidden",
            r"C:\work\proj\.env::$DATA",
            r"C:\work\proj\keys.\server.pem",
            r"C:\work\proj\data\BACKUPS\a",
            r"C:\work\.\proj\x\..\..\proj\.env",
            "..env/../.env",
            // (A drive's name further on is a name, as Windows reads it before opening anything.)
            r"C:\work\proj\x\C:\..\.env",
            r"C:\work\proj\C:\x\.env",
            "x/D:/../.env",
        ] {
            assert!(hidden(&s, yes), "{yes}");
        }
        // (A short 8.3 name of a file that isn't on the disk can't be looked up: the patterns that keep their ending
        // still hold for it, "SECRET~1.KEY". Those that are: short_names_on_the_disk.)
        assert!(hidden(&s, r"C:\work\proj\SECRET~1.KEY"));
        // Elsewhere is elsewhere, however written.
        for no in [
            r"C:\work\proj\C:.env",
            r"\\server\share\proj\.env",
            r"\\?\UNC\server\share\.env",
            r"C:\work\proj2\.env",
            r"..\x\.env",
        ] {
            assert!(!hidden(&s, no), "{no}");
        }
    }
    /// Windows' own short name of a file, when the disk makes them.
    fn short_name(p: &std::path::Path) -> Option<String> {
        use ::windows::Win32::Storage::FileSystem::GetShortPathNameW;
        let wide: Vec<u16> = p.as_os_str().to_string_lossy().encode_utf16().chain(Some(0)).collect();
        let mut buf = vec![0u16; 1024];
        // SAFETY: `wide` ends with a 0; the buffer's length is what it's told.
        let n = unsafe { GetShortPathNameW(::windows::core::PCWSTR(wide.as_ptr()), Some(&mut buf)) } as usize;
        let short = String::from_utf16_lossy(&buf[..n.min(buf.len())]);
        (n > 0 && short.contains('~')).then_some(short)
    }
    #[test]
    fn short_names_on_the_disk() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("project folder");
        std::fs::create_dir_all(folder.join("secrets-of-the-app")).unwrap();
        for f in [".env", "credentials.json", "secrets-of-the-app/token.txt"] {
            std::fs::write(folder.join(f), "x").unwrap();
        }
        let s = Scope {
            folder: files::text(&folder),
            hide: vec!["**/.env".into(), "credentials.json".into(), "secrets-of-the-app/**".into()],
            roots: vec![files::text(&folder)],
            ..Default::default()
        };
        let mut looked = 0;
        for f in [".env", "credentials.json", "secrets-of-the-app/token.txt"] {
            let Some(short) = short_name(&folder.join(f)) else { continue };
            looked += 1;
            assert!(hidden(&s, &short), "{short}");
            let name = short.rsplit('\\').next().unwrap().to_string();
            assert!(hidden(&s, &name) || f.contains('/'), "{name}");
            assert!(hidden(&s, &format!("{short}::$DATA")), "{short}::$DATA");
            assert!(command_names_hidden(&s, &format!("type {short}")), "type {short}");
        }
        // (The folder itself by its short name, as a temporary folder often is.)
        if let Some(short) = short_name(&folder) {
            let s = Scope { folder: short.clone(), roots: vec![short], ..s.clone() };
            assert!(hidden(&s, &files::text(folder.join(".env"))));
            assert!(hidden(&s, ".env"));
        }
        // (A disk that makes no short names has nothing to look up.)
        eprintln!("short names looked at: {looked}");
        assert!(!hidden(&s, "README~1.MD"));
    }
    #[test]
    fn a_share_as_the_folder() {
        let s = scope(r"\\server\share\proj", None);
        assert!(hidden(&s, r"\\SERVER\Share\proj\.env"));
        assert!(hidden(&s, r"\\?\UNC\server\share\proj\.env"));
        assert!(!hidden(&s, r"\\server\share\.env"));
    }
    #[test]
    fn commands_and_inputs() {
        let s = scope(F, Some(O));
        assert!(command_names_hidden(&s, "cat .env"));
        assert!(command_names_hidden(&s, "type \"C:/work/proj/.env\" | more"));
        assert!(command_names_hidden(&s, r"Get-Content -Path=..\..\shared\other\x.sqlite"));
        assert!(command_names_hidden(&s, "cat app.db"), "a name in the other folder, said from there");
        assert!(command_names_hidden(&s, "npm test -- --env=.env"), "a word after \"=\" is a word");
        assert!(!command_names_hidden(&s, "npm test -- --env-file"));
        assert!(names_hidden(&s, &json!({ "file_path": "x/.env" })));
        assert!(names_hidden(&s, &json!({ "path": "/c/work/proj/.env" })));
        assert!(!names_hidden(&s, &json!({ "file_path": 3, "command": ".env" })));
    }
    #[test]
    fn deny_rules_however_the_folder_is_written() {
        let rule = |folder: &str| {
            let s = Scope {
                folder: folder.into(),
                roots: vec![folder.into()],
                hide: vec!["**/.env".into()],
                ..Default::default()
            };
            deny_settings(&s).unwrap()["permissions"]["deny"][0].as_str().unwrap().to_string()
        };
        // (As Node's path.resolve gives them, then "C:" as "//c".)
        assert_eq!(rule("C:/work/proj/"), "Read(//c/work/proj/**/.env)");
        assert_eq!(rule(r"C:\work\proj\."), "Read(//c/work/proj/**/.env)");
        assert_eq!(rule(r"c:\WORK\x\..\proj"), "Read(//c/WORK/proj/**/.env)");
        assert_eq!(rule(r"\\server\share\proj\"), "Read(///server/share/proj/**/.env)");
        // Every pattern, for every folder, both ways; written with backslashes or "./" as plain ones.
        let mut s = scope(F, Some(O));
        s.hide = vec![r"secrets\*.txt".into(), "./top.db".into(), "/data/x".into()];
        let deny: Vec<String> =
            serde_json::from_value(deny_settings(&s).unwrap()["permissions"]["deny"].clone()).unwrap();
        assert_eq!(deny.len(), 12);
        assert!(deny.contains(&"Edit(//c/work/proj/secrets/*.txt)".to_string()));
        assert!(deny.contains(&"Read(//d/shared/other/top.db)".to_string()));
        assert!(deny.contains(&"Edit(//d/shared/other/data/x)".to_string()));
    }
    #[test]
    fn rules_and_places() {
        let s = scope(F, Some(O));
        let deny = deny_settings(&s).unwrap();
        assert_eq!(deny["permissions"]["deny"][0], "Read(//c/work/proj/**/.env)");
        assert_eq!(deny["permissions"]["deny"][1], "Edit(//c/work/proj/**/.env)");
        assert!(deny_settings(&Scope { hide: vec![], ..s.clone() }).is_none());
        let at = |f: &str| place_of(Some(&s), F, &json!(f));
        assert_eq!(at("src/a.ts"), Some(PlaceOf { file: "src/a.ts".into(), root: None }));
        assert_eq!(at(r"c:\work\proj\src\a.ts").unwrap().file, "src/a.ts");
        assert_eq!(at(r"D:\shared\other\b.ts"), Some(PlaceOf { file: "other/b.ts".into(), root: Some(O.into()) }));
        assert_eq!(at(O), Some(PlaceOf { file: "other".into(), root: Some(O.into()) }));
        assert_eq!(at(r"E:\x\y.ts").unwrap().file, "E:/x/y.ts");
        assert_eq!(place_of(None, F, &json!("")), None);
    }
}

#[test]
fn words() {
    let s = Scope { folder: "/p".into(), ..Default::default() };
    assert_eq!(scope_words(&s, false), "");
    let mut s = scope("/p", Some("/q"));
    s.hide.clear();
    let w = scope_words(&s, true);
    assert!(w.starts_with("\n\nThis project has another folder besides the one you work in (/p): \"other\" (/q)."));
    assert!(w.contains("changes in \"other\" are made directly"));
}
#[test]
fn patterns() {
    assert!(matcher::test("**/.env", ".env") && matcher::test("**/.env", "a/b/.env"));
    assert!(
        matcher::test("./data/backups/**", "data/backups/a/b") && !matcher::test("data/backups/**", "x/data/backups/a")
    );
    assert!(matcher::test("*.key", "a.key") && !matcher::test("*.key", "d/a.key"));
    assert!(matcher::test("a?c.(x)", "abc.(x)") && !matcher::test("a?c", "a/c"));
}
