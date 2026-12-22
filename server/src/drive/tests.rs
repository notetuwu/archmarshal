// Drive on throwaway folders: keeping the browser's paths inside a drive (the security of the whole app, with the odd
// spellings Windows has), what's private, listing, changing, the trash, the routes, notes, activity and colours.
use super::*;
use crate::base::serve::{Server, listen_free};
use crate::base::*;
use std::path::Path;

fn put(root: &Path, rel: &str, text: &str) {
    let p = root.join(rel);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, text).unwrap();
}
fn root() -> tempfile::TempDir {
    tempfile::Builder::new().prefix("drive-test-").tempdir().unwrap()
}
fn s(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}
fn refused(r: Res<impl std::fmt::Debug>, what: &str) {
    match r {
        Err(e) => assert!(e.is("PathError"), "{what}: {}", e.message),
        Ok(v) => panic!("should refuse {what}: {v:?}"),
    }
}

#[test]
fn segments_take_plain_paths() {
    let seg = |p: &str| segments_of(p).unwrap();
    assert!(seg("").is_empty());
    assert_eq!(seg("a"), ["a"]);
    assert_eq!(seg("a/b/c"), ["a", "b", "c"]);
    assert_eq!(seg("./a//b/"), ["a", "b"]);
    assert!(segments(&Value::Null).unwrap().is_empty());
    refused(segments(&json!(5)), "a number");
}

#[test]
fn segments_refuse_every_way_out() {
    let bad = [
        "..",
        "../x",
        "a/..",
        "a/../b",
        "..\\..\\windows",
        "a\\..\\b",
        "%2e%2e",
        "%2e%2e/x",
        "%252e%252e",
        "..%2ff",
        "a/..%2fb",
        "..%5C..%5Cx",
        "%25252e%25252e/x",
        // absolute paths, drive letters and UNC
        "/etc/passwd",
        "\\windows\\system32",
        "C:\\Users",
        "C:windows",
        "\\\\server\\share",
        "/",
        "//server/share",
        "\\\\?\\C:\\Windows",
        "\\\\.\\PhysicalDrive0",
        "file:///etc/passwd",
        // null bytes and names Windows can't hold
        "a\0b",
        "a:b",
        "a|b",
        "a\nb",
        "a%00b",
        "x/a::$DATA",
        "secret.txt::$DATA",
        "a?b",
        "a*b",
        "a<b",
        "a\"b",
    ];
    for b in bad {
        refused(segments_of(b), b);
    }
}

#[test]
#[cfg(windows)]
fn segments_refuse_what_windows_spells_otherwise() {
    for b in [
        "Beta.",
        "Beta ",
        "Beta. ",
        "a/b./c",
        "x/name...",
        "CON",
        "con.txt",
        "Nul",
        "nul.tar.gz",
        "COM1",
        "com¹",
        "LPT9.log",
        "conin$",
        "CONOUT$",
        "aux",
        "prn.md",
        "CON .txt",
        "nul  .x",
        "sub/AUX",
        "Beta.\\x",
        "x/ ",
        "...",
        "a. /b",
        "COM0",
        "lpt³.txt",
        "NUL:",
        "con/x",
    ] {
        refused(segments_of(b), b);
    }
    // (Names that only look like them are fine.)
    assert_eq!(segments_of("console/connect.txt").unwrap(), ["console", "connect.txt"]);
    assert_eq!(segments_of(".hidden/a.b").unwrap(), [".hidden", "a.b"]);
}

#[test]
fn segments_with_mixed_slashes_and_streams() {
    let seg = |p: &str| segments_of(p).unwrap();
    assert_eq!(seg("a/b\\c"), ["a", "b", "c"]);
    assert_eq!(seg("a\\/b//\\c"), ["a", "b", "c"]);
    assert_eq!(seg("a/.\\b/./"), ["a", "b"]);
    for b in [
        "a/..\\b",
        "a\\..",
        "a\\%2e%2e/b",
        "a/%2e%2e%5cb",
        "a/%2E%2E%2Fb",
        "..%2f",
        "\\/x",
        "/\\x",
        "//?/C:/x",
        "\\\\?\\UNC\\server\\x",
        "\\??\\C:\\x",
        "a.txt:Zone.Identifier",
        "a.txt:$DATA",
        "dir/x::$INDEX_ALLOCATION",
        "C:/x",
        "c:x",
        "a/C:\\x",
    ] {
        refused(segments_of(b), b);
    }
}

#[test]
#[cfg(windows)]
fn short_names_mean_the_long_ones() {
    let (r, out) = (root(), root());
    std::fs::create_dir_all(r.path().join("Beta Folder").join("Inner")).unwrap();
    put(out.path(), "secret.txt", "secret");
    let root = s(r.path());
    // (8.3 names can be switched off for a disk: then there is nothing to check.)
    if !r.path().join("BETAFO~1").exists() {
        return;
    }
    assert_eq!(canonical_rel(&root, "BETAFO~1/Inner/new.txt").unwrap(), "Beta Folder/Inner/new.txt");
    assert_eq!(canonical_rel(&root, "betafo~1/inner").unwrap(), "Beta Folder/Inner");
    let p = resolve(&root, "BETAFO~1/Inner").unwrap();
    assert!(p.starts_with(&s(&safe::real(r.path()).unwrap())), "{p}");
    refused(resolve(&root, "BETAFO~1/../.."), "leaving by a short name");
    if link_dir(out.path(), &r.path().join("Outside Link")) && r.path().join("OUTSID~1").exists() {
        refused(resolve(&root, "OUTSID~1/secret.txt"), "a junction by its short name");
        refused(resolve_dir(&root, "outsid~1"), "a junction folder by its short name");
    }
}

#[test]
fn resolve_stays_inside() {
    let r = root();
    let base = safe::real(r.path()).unwrap();
    std::fs::create_dir(r.path().join("inner")).unwrap();
    put(r.path(), "a.txt", "hi");
    let root = s(r.path());
    assert_eq!(resolve(&root, "a.txt").unwrap(), s(&base.join("a.txt")));
    assert_eq!(resolve(&root, "inner/new.txt").unwrap(), s(&base.join("inner").join("new.txt")));
    assert_eq!(resolve(&root, "").unwrap(), s(&base));
    for b in ["..", "../outside", "..\\outside", "inner/../../outside", "%2e%2e/outside", "%252e%252e/outside"] {
        refused(resolve(&root, b), b);
    }
    refused(resolve(&root, &s(&std::env::temp_dir().join("x"))), "a full path");
    refused(resolve(&root, "a.txt/inside"), "a file as a folder");
    refused(resolve_dir(&root, "a.txt"), "a file as a folder");
    refused(resolve_dir(&root, "missing"), "a folder that isn't there");
}

fn link_dir(to: &Path, at: &Path) -> bool {
    #[cfg(windows)]
    {
        // (A junction needs no rights: mklink /J.)
        std::process::Command::new("cmd")
            .args(["/c", "mklink", "/J"])
            .arg(at)
            .arg(to)
            .output()
            .is_ok_and(|o| o.status.success())
    }
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(to, at).is_ok()
    }
}

#[test]
fn links_and_junctions_are_refused() {
    let (r, out) = (root(), root());
    put(out.path(), "secret.txt", "secret");
    let root = s(r.path());
    if link_dir(out.path(), &r.path().join("link")) {
        refused(resolve(&root, "link/secret.txt"), "through a junction");
        refused(resolve_dir(&root, "link"), "a junction folder");
        refused(canonical_rel(&root, "link/secret.txt").and_then(|_| resolve(&root, "link")), "a junction");
        let names: Vec<String> =
            task::run(list(&root, "", ListOpts::default())).unwrap().into_iter().map(|e| e.name).collect();
        assert!(!names.contains(&"link".to_string()), "links aren't listed");
        refused(task::run(trash_one(&root, "link/secret.txt")), "trashing through it");
    }
}

#[test]
fn canonical_rel_spells_as_the_disk() {
    let r = root();
    std::fs::create_dir_all(r.path().join("Beta Folder").join("Inner")).unwrap();
    let root = s(r.path());
    assert_eq!(canonical_rel(&root, "Beta Folder/Inner/new.txt").unwrap(), "Beta Folder/Inner/new.txt");
    if cfg!(windows) {
        assert_eq!(canonical_rel(&root, "beta folder/INNER").unwrap(), "Beta Folder/Inner");
    }
    std::fs::create_dir(r.path().join("..notes")).unwrap();
    assert_eq!(canonical_rel(&root, "..notes").unwrap(), "..notes", "a name that starts with two dots is inside");
    refused(canonical_rel(&root, "../x"), "leaving");
}

#[test]
fn unique_names() {
    let r = root();
    let d = s(r.path());
    assert_eq!(unique_name(&d, "new.txt"), "new.txt");
    put(r.path(), "a.txt", "");
    assert_eq!(unique_name(&d, "a.txt"), "a (2).txt");
    put(r.path(), "a (2).txt", "");
    assert_eq!(unique_name(&d, "a.txt"), "a (3).txt");
    assert_eq!(unique_name(&d, "a (2).txt"), "a (3).txt");
    put(r.path(), ".env", "");
    assert_eq!(unique_name(&d, ".env"), ".env (2)");
}

#[test]
#[cfg(windows)]
fn a_whole_disk_as_the_drive() {
    let tmp = safe::real(&std::env::temp_dir()).unwrap();
    let disk = s(tmp.ancestors().last().unwrap());
    let inside = s(tmp.strip_prefix(&disk).unwrap()).replace('\\', "/");
    assert_eq!(resolve(&disk, &inside).unwrap().to_lowercase(), s(&tmp).to_lowercase());
    refused(resolve(&disk, "../x"), "leaving the disk");
    assert!(is_system_disk(&SYSTEM_DISK), "the system's disk");
    assert!(is_system_disk(&format!("{}\\", SYSTEM_DISK.trim_end_matches('\\'))));
}

#[test]
fn private_names() {
    for n in [
        ".ssh",
        ".env",
        ".env.local",
        "id_rsa",
        "id_ed25519_work",
        "server.key",
        "prod.env",
        "AppData",
        "credentials.json",
        "x.tfstate",
        "wallet.dat",
    ] {
        assert!(is_private(n, &format!("/nowhere/{n}")), "{n}");
    }
    for n in ["photos", "notes.txt", "env.md", "keys"] {
        assert!(!is_private(n, &format!("/nowhere/{n}")), "{n}");
    }
    assert!(is_private_root("D:\\Backup\\.ssh\\x"));
    assert!(!is_private_root("D:\\Backup\\.env.example"));
    assert!(!is_private_root("D:\\Photos"));
    // (A Keynote presentation is a zip.)
    let r = root();
    std::fs::write(r.path().join("talk.key"), b"PK\x03\x04rest").unwrap();
    assert!(!is_private("talk.key", &s(&r.path().join("talk.key"))));
}

mod colours_activity;
mod files;
mod pictures;
mod remote;
mod routes;
