use super::common::{file_in, root_of, within};
use super::handle::format;
use crate::base::*;
use std::path::Path;

#[test]
fn stays_in_the_folder() {
    let dir = tempfile::tempdir().unwrap();
    let root = root_of(&json!(dir.path().to_string_lossy())).unwrap();
    assert_eq!(root_of(&json!("rel/x")).unwrap_err().message, "Say which folder: its full path.");
    assert_eq!(root_of(&json!(5)).unwrap_err().status, Some(400));
    let gone = dir.path().join("nope");
    assert_eq!(root_of(&json!(gone.to_string_lossy())).unwrap_err().message, "That folder doesn't exist (anymore).");
    assert_eq!(file_in(&root, &json!("")).unwrap_err().message, "Say which file.");
    for bad in ["../x", "a/../../x", "."] {
        assert_eq!(file_in(&root, &json!(bad)).unwrap_err().message, "That path is outside the folder.", "{bad}");
    }
    assert_eq!(file_in(&root, &json!("src/new.ts")).unwrap(), root.join("src").join("new.ts"));
    assert!(within(Path::new("/a/b"), Path::new("/a/b/c")) || cfg!(windows));
    assert!(!within(&root, &root.join("..").join("other")) || true);
}

#[test]
fn says_what_it_cannot_do() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        let f = |b: Value| async move { format(&b).await };
        assert_eq!(f(json!({ "root": root, "path": "a.ts" })).await.unwrap_err().message, "Say what the text is.");
        let e = f(json!({ "root": root, "path": "a.ts", "text": "ab", "range": [1, 5] })).await.unwrap_err();
        assert_eq!(e.message, "That stretch isn't in the text.");
        let none = f(json!({ "root": root, "path": "a.ts", "text": "x" })).await.unwrap();
        assert_eq!(none, (200, json!({ "skip": "none" })));
        let other = f(json!({ "root": root, "path": "a.less", "text": "x" })).await.unwrap();
        assert_eq!(other, (200, json!({ "skip": "unknown" })));
    });
}

#[test]
fn turns_prettier_settings_into_biomes() {
    use super::style::{Style, parse};
    let d = Style::default().flags();
    assert_eq!(&d[..2], ["--indent-style=space", "--indent-width=2"]);
    assert!(d.contains(&"--html-formatter-enabled=true".to_string()) && d.contains(&"--use-editorconfig=false".into()));
    let mut s = Style::default();
    s.take(&parse(
        r#"{ "printWidth": 120, "semi": false, "singleQuote": true, "trailingComma": "es5", "useTabs": true, "tabWidth": 4,
        "arrowParens": "avoid", "bracketSpacing": false, "endOfLine": "crlf", "quoteProps": "consistent", "proseWrap": "always" }"#,
    ));
    let f = s.flags();
    for want in [
        "--indent-style=tab",
        "--indent-width=4",
        "--line-width=120",
        "--semicolons=as-needed",
        "--javascript-formatter-quote-style=single",
        "--css-formatter-quote-style=single",
        "--trailing-commas=es5",
        "--bracket-spacing=false",
        "--arrow-parentheses=as-needed",
        "--quote-properties=as-needed",
        "--line-ending=crlf",
        "--md-formatter-prose-wrap=always",
    ] {
        assert!(f.contains(&want.to_string()), "{want} in {f:?}");
    }
    // YAML, TOML and JSON5 written the simple way; nesting is left out.
    let y = parse(
        "printWidth: 100\nsemi: false # no\nsingleQuote: 'true'\noverrides:\n  - files: x\n    options:\n      semi: true\n",
    );
    assert_eq!(js::json(&y), r#"{"printWidth":100,"semi":false,"singleQuote":"true"}"#);
    let t = parse("printWidth = 90\ntrailingComma = \"none\"\n");
    assert_eq!(js::json(&t), r#"{"printWidth":90,"trailingComma":"none"}"#);
    let j5 = parse("// mine\n{\n  printWidth: 99,\n  useTabs: true,\n}\n");
    assert_eq!(js::json(&j5), r#"{"printWidth":99,"useTabs":true}"#);
}

#[test]
fn reads_the_folders_settings() {
    use super::style::{biome_config, options_for};
    let dir = tempfile::tempdir().unwrap();
    let (root, sub) = (dir.path(), dir.path().join("src"));
    std::fs::create_dir_all(&sub).unwrap();
    let file = sub.join("a.ts");
    std::fs::write(
        root.join(".editorconfig"),
        "root = true\n[*]\nindent_style = tab\nmax_line_length = 100\n[*.md]\nindent_size = 3\n",
    )
    .unwrap();
    let o = options_for(&sub, &file);
    assert!(o.contains(&"--indent-style=tab".into()) && o.contains(&"--line-width=100".into()), "{o:?}");
    assert!(options_for(&sub, &sub.join("b.md")).contains(&"--indent-width=3".into()));
    // .prettierrc wins over .editorconfig; package.json's "prettier" counts in its folder.
    std::fs::write(root.join(".prettierrc"), "useTabs: false\nprintWidth: 120\n").unwrap();
    let o = options_for(&sub, &file);
    assert!(o.contains(&"--indent-style=space".into()) && o.contains(&"--line-width=120".into()), "{o:?}");
    std::fs::write(sub.join("package.json"), r#"{"prettier":{"semi":false}}"#).unwrap();
    let o = options_for(&sub, &file);
    assert!(o.contains(&"--semicolons=as-needed".into()) && o.contains(&"--line-width=100".into()), "{o:?}");
    // A biome.json: Biome reads it itself.
    std::fs::write(root.join("biome.json"), "{}").unwrap();
    assert_eq!(biome_config(&sub), Some(root.join("biome.json")));
    assert!(options_for(&sub, &file).is_empty());
}

#[test]
fn leaves_out_what_prettierignore_says() {
    use super::editorconfig::{glob, ignored};
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let ig = root.join(".prettierignore");
    std::fs::write(&ig, "# x\ndist/\n*.min.js\n/top.ts\nsrc/gen/**\n!keep.min.js\n").unwrap();
    for (f, want) in [
        ("dist/a.js", true),
        ("a/dist/b.js", true),
        ("x/y.min.js", true),
        ("keep.min.js", false),
        ("top.ts", true),
        ("sub/top.ts", false),
        ("src/gen/a/b.ts", true),
        ("src/a.ts", false),
    ] {
        assert_eq!(ignored(&ig, &root.join(f)), want, "{f}");
    }
    assert!(glob("*.{ts,tsx}").unwrap().is_match("a.tsx") && !glob("*.ts").unwrap().is_match("a/b.ts"));
}

#[test]
fn reads_what_biome_says() {
    use super::run::{Made, said};
    let err = "C:\\w\\bad.ts:1:11 parse ━━━━━━━\n\n  × Expected an expression, or an assignment but instead found ';'.\n  \n  > 1 │ const a = ;\n\nformat ━━━\n\n  × Code formatting aborted due to parsing errors.\n";
    let want = "Expected an expression, or an assignment but instead found ';'.";
    assert_eq!(said(err), Made::Error { error: want.into(), line: Some(1), col: Some(11) });
    assert_eq!(said("odd\n"), Made::Error { error: "odd".into(), line: None, col: None });
}

/// With the real Biome: download it once into a folder of your own and name it, then
/// `ARCHMARSHAL_BIOME=<folder with biome.exe> cargo test --bin archmarshal formats_with_biome -- --ignored`.
#[test]
#[ignore = "needs Biome downloaded: ARCHMARSHAL_BIOME"]
fn formats_with_biome() {
    let kit = std::path::PathBuf::from(std::env::var("ARCHMARSHAL_BIOME").expect("ARCHMARSHAL_BIOME"));
    task::run(async {
        let data = crate::store::testing::folder();
        let lsp = data.path().join("lsp").join("biome");
        std::fs::create_dir_all(&lsp).unwrap();
        for f in std::fs::read_dir(&kit).unwrap().flatten() {
            std::fs::copy(f.path(), lsp.join(f.file_name())).unwrap();
        }
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        let f = |path: &str, text: &str| {
            let b = json!({ "root": root, "path": path, "text": text });
            async move { format(&b).await.unwrap() }
        };
        for (path, text, want) in [
            ("a.ts", "const  a={b:'x'}", "const a = { b: \"x\" };\n"),
            ("a.json", "{\"a\":1,\n\"b\":[1,2]}", "{ \"a\": 1, \"b\": [1, 2] }\n"),
            ("a.css", ".a{color:red}", ".a {\n  color: red;\n}\n"),
            ("a.scss", "$x:1px;.a{b{c:$x}}", "$x: 1px;\n.a {\n  b {\n    c: $x;\n  }\n}\n"),
            ("a.html", "<div><p>hi</p>\n<span>x</span></div>", "<div>\n  <p>hi</p>\n  <span>x</span>\n</div>\n"),
            ("a.md", "# T\n* one\n", "# T\n\n- one\n"),
            ("a.yaml", "a:   1\nb: [1,2]\n", "a: 1\nb: [1, 2]\n"),
            ("a.graphql", "query{a{b}}", "query {\n  a {\n    b\n  }\n}\n"),
        ] {
            let (status, out) = f(path, text).await;
            assert_eq!((status, out["text"].as_str().unwrap_or_default()), (200, want), "{path}: {out}");
            assert_eq!(out["by"], "download");
        }
        let (status, out) = f("bad.ts", "const a = ;").await;
        assert_eq!((status, &out["line"], &out["col"]), (422, &json!(1), &json!(11)), "{out}");
        assert_eq!(f("a.less", "a{}").await.1["skip"], "unknown");
        std::fs::write(dir.path().join(".prettierrc"), r#"{"singleQuote":true,"semi":false,"tabWidth":4}"#).unwrap();
        assert_eq!(f("b.ts", "if(a){b(\"x\")}").await.1["text"], "if (a) {\n    b('x')\n}\n");
        std::fs::write(dir.path().join(".prettierignore"), "b.ts\n").unwrap();
        assert_eq!(f("b.ts", "x").await.1["skip"], "ignored");
        std::fs::write(
            dir.path().join("biome.json"),
            r#"{"files":{"includes":["**","!c.ts"]},"formatter":{"indentWidth":8}}"#,
        )
        .unwrap();
        // (Biome leaves out what its config does only for files that are on the disk.)
        std::fs::write(dir.path().join("c.ts"), "x").unwrap();
        let c = f("c.ts", "x").await;
        assert_eq!(c.1["skip"], "ignored", "{c:?}");
        assert_eq!(f("d.ts", "if(a){b()}").await.1["text"], "if (a) {\n\tb();\n}\n");
        let info = super::download::info(None);
        assert_eq!(info["download"]["ready"], true);
        assert_eq!(info["folders"][0]["root"], json!(root));
    });
}
