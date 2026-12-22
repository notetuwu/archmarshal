// Apps in a drive: what a description may say, what's found, and a zip checked and unpacked. (Installing one whole,
// with a program that starts, is tried by hand: docs/apps.md.)
use super::known::Place;
use super::package::{Package, clean_package, command_in, program_of, read_package};
use super::unpack::{download, unpack};
use crate::base::*;
use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::Path;

fn said(sha256: &str, size: u64) -> Value {
    json!({
        "id": "notes", "name": "Notes", "version": "1.2.0", "url": "http://127.0.0.1:5999",
        "start": "\"My Notes.exe\" --background", "file": "notes.zip", "size": size, "sha256": sha256,
    })
}
fn zip_of(entries: &[(&str, &str)], to: &Path) {
    let mut z = zip::ZipWriter::new(std::fs::File::create(to).unwrap());
    for (name, text) in entries {
        z.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
        z.write_all(text.as_bytes()).unwrap();
    }
    z.finish().unwrap();
}

#[test]
fn what_a_description_may_say() {
    let sum = "a".repeat(64);
    let p = clean_package(&said(&sum, 10)).unwrap();
    assert_eq!((p.id.as_str(), program_of(&p.start).as_str()), ("notes", "My Notes.exe"));
    assert_eq!(program_of("bin\\notes.exe -q"), "bin/notes.exe");
    let whole = command_in(std::path::Path::new("C:/a b"), "\"My Notes.exe\" --background");
    assert_eq!(whole.replace('\\', "/"), "\"C:/a b/My Notes.exe\" --background");
    for (key, bad) in [
        ("id", json!("../x")),
        ("url", json!("http://192.168.1.4:5999")),
        ("url", json!("https://example.com")),
        ("file", json!("../notes.zip")),
        ("file", json!("notes.exe")),
        ("start", json!("notes.exe & del x")),
        ("version", json!("new")),
        ("size", json!(0)),
        ("sha256", json!("abc")),
    ] {
        let mut v = said(&sum, 10);
        v[key] = bad;
        assert!(clean_package(&v).is_none(), "{key} {}", v[key]);
    }
}

#[test]
fn an_app_in_a_drive() {
    task::run(async {
        let data = crate::store::testing::folder();
        crate::drive::forget();
        let top = tempfile::tempdir().unwrap();
        let folder = top.path().join("Notes");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::create_dir_all(top.path().join("Photos")).unwrap();
        zip_of(&[("My Notes.exe", "x"), ("res/a.txt", "hello")], &folder.join("notes.zip"));
        let bytes = std::fs::read(folder.join("notes.zip")).unwrap();
        let sum = hex::encode(Sha256::digest(&bytes));
        let text = format!("\u{feff}{}", said(&sum, bytes.len() as u64));
        std::fs::write(folder.join("archmarshal-app.json"), text).unwrap();
        let drive = crate::drive::add_drive("Shared", &files::text(top.path())).unwrap();

        let v = super::find::found(true).await;
        assert_eq!(v["apps"].as_array().unwrap().len(), 1);
        let a = &v["apps"][0];
        assert_eq!((a["rel"].as_str(), a["driveName"].as_str()), (Some("Notes"), Some("Shared")));
        assert_eq!((&a["installed"], &a["newer"]), (&Value::Null, &json!(false)));

        let place = Place { drive: drive.id.clone(), rel: "Notes".into() };
        let p = read_package(&place).await.unwrap();
        let (to, into) = (top.path().join("got.zip"), top.path().join("out"));
        download(&place.drive, &place.rel, &p, &to, |_| {}).await.unwrap();
        unpack(&to, &into).unwrap();
        assert_eq!(std::fs::read_to_string(into.join("res/a.txt")).unwrap(), "hello");
        let other = Package { sha256: "b".repeat(64), ..p };
        assert!(download(&place.drive, &place.rel, &other, &to, |_| {}).await.is_err(), "another file");
        assert!(read_package(&Place { rel: "Photos".into(), ..place }).await.is_err());
        drop(data);
    });
}

#[test]
fn a_zip_stays_in_its_folder() {
    let top = tempfile::tempdir().unwrap();
    for (i, bad) in ["../out.txt", "a/../../out.txt", "/out.txt", "C:/out.txt", "a\\..\\..\\out.txt"].iter().enumerate()
    {
        let file = top.path().join(format!("{i}.zip"));
        zip_of(&[(bad, "x")], &file);
        assert!(unpack(&file, &top.path().join("in").join(i.to_string())).is_err(), "{bad}");
    }
    assert!(!top.path().join("out.txt").exists() && !top.path().join("in/out.txt").exists());
}
