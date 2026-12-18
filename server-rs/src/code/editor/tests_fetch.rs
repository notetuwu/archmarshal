// The downloader against a registry of our own: a good package, a wrong checksum, a cut connection, a package for
// another system, and PyPI's wheels.
use super::find::kit_dir;
use super::install::fetch_kit;
use super::servers::{arch, exe, kit, platform};
use crate::base::reply::{pipe, whole};
use crate::base::serve::{Server, listen_free};
use crate::base::*;
use base64::Engine;
use sha2::{Digest, Sha256, Sha512};
use std::cell::RefCell;
use std::io::Write;

/// What the stand-in registry serves now.
#[derive(Clone, Default)]
struct Reg {
    os: String,
    /// The checksum it says (None: the right one).
    sum: Option<String>,
    cut: bool,
    wheels: Vec<String>,
}
fn tgz() -> Vec<u8> {
    let mut t = tar::Builder::new(flate2::write::GzEncoder::new(vec![], flate2::Compression::fast()));
    for (name, body) in [(format!("package/{}", exe("biome")), "program"), ("package/README.md".into(), "junk")] {
        let mut h = tar::Header::new_gnu();
        h.set_size(body.len() as u64);
        h.set_mode(0o755);
        h.set_cksum();
        t.append_data(&mut h, name, body.as_bytes()).unwrap();
    }
    t.into_inner().unwrap().finish().unwrap()
}
fn wheel() -> Vec<u8> {
    let mut z = zip::ZipWriter::new(std::io::Cursor::new(vec![]));
    let o = zip::write::SimpleFileOptions::default();
    for (name, body) in
        [(format!("pyrefly-9.9.9.data/scripts/{}", exe("pyrefly")), "py"), ("pyrefly/__init__.py".into(), "")]
    {
        z.start_file(name, o).unwrap();
        z.write_all(body.as_bytes()).unwrap();
    }
    z.finish().unwrap().into_inner()
}
/// This system's wheel tag, as PyPI names it.
fn our_tag() -> &'static str {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("windows", "aarch64") => "win_arm64",
        ("windows", _) => "win_amd64",
        ("macos", "aarch64") => "macosx_11_0_arm64",
        ("macos", _) => "macosx_10_12_x86_64",
        (_, "aarch64") => "manylinux_2_17_aarch64",
        _ => "manylinux2014_x86_64.manylinux_2_17_x86_64",
    }
}
async fn registry(reg: Rc<RefCell<Reg>>) -> (String, Server) {
    let (listener, port) = listen_free(0, 0).await.unwrap();
    let url = format!("http://127.0.0.1:{port}");
    let base = url.clone();
    let handler = Rc::new(move |req: Rc<Req>| {
        let (r, base) = (reg.borrow().clone(), base.clone());
        Box::pin(async move {
            let ok = |v: Value| whole(200, &[("content-type", "application/json")], js::json(&v));
            let (pkg, whl) = (tgz(), wheel());
            match req.path() {
                "/@biomejs/biome/latest" => ok(json!({ "version": "9.9.9" })),
                p if p.starts_with("/@biomejs/cli-") && p.ends_with("/9.9.9") => {
                    let sum = r.sum.unwrap_or_else(|| {
                        let s = base64::engine::general_purpose::STANDARD.encode(Sha512::digest(&pkg));
                        format!("sha512-{s}")
                    });
                    let tarball = format!("{base}/biome.tgz");
                    ok(json!({ "os": [r.os], "cpu": [arch()], "dist": { "tarball": tarball, "integrity": sum } }))
                }
                "/biome.tgz" if r.cut => {
                    let half = futures_util::stream::iter([
                        Ok(bytes::Bytes::copy_from_slice(&pkg[..pkg.len() / 2])),
                        Err(fail!("cut")),
                    ]);
                    pipe(200, &[], Some(pkg.len() as u64), half)
                }
                "/biome.tgz" => whole(200, &[], pkg),
                "/pypi/pyrefly/json" => {
                    let sha = hex::encode(Sha256::digest(&whl));
                    let urls: Vec<Value> = r
                        .wheels
                        .iter()
                        .map(|t| json!({ "filename": format!("pyrefly-9.9.9-py3-none-{t}.whl"), "url": format!("{base}/p.whl"), "digests": { "sha256": sha } }))
                        .collect();
                    ok(json!({ "info": { "version": "9.9.9" }, "urls": urls }))
                }
                "/p.whl" => whole(200, &[], whl),
                _ => whole(404, &[], "{}"),
            }
        }) as Soon<Reply>
    });
    (url, Server::start(listener, handler))
}

#[test]
fn downloads_and_checks_a_package() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let reg = Rc::new(RefCell::new(Reg { os: platform().into(), ..Reg::default() }));
        let (url, _server) = registry(reg.clone()).await;
        let biome = kit("biome");
        // A good one: only the program and what says its version are kept.
        assert_eq!(fetch_kit(biome, &url, &url).await.unwrap(), "9.9.9");
        let dir = kit_dir("biome");
        assert_eq!(std::fs::read_to_string(dir.join(exe("biome"))).unwrap(), "program");
        assert!(!dir.join("README.md").exists());
        assert_eq!(super::install::versions("biome"), "biome 9.9.9");
        let left = |d: &std::path::Path| std::fs::read_dir(d).unwrap().flatten().map(|e| e.file_name()).count();
        assert_eq!(left(&super::servers::lsp_dir()), 1);
        // A wrong checksum: refused, and what was there stays.
        reg.borrow_mut().sum = Some(format!("sha512-{}", base64::engine::general_purpose::STANDARD.encode([0u8; 64])));
        let e = fetch_kit(biome, &url, &url).await.unwrap_err();
        assert!(e.message.contains("checksum"), "{}", e.message);
        assert!(dir.join(exe("biome")).is_file());
        assert_eq!(left(&super::servers::lsp_dir()), 1);
        // A connection cut halfway.
        reg.borrow_mut().sum = None;
        reg.borrow_mut().cut = true;
        let e = fetch_kit(biome, &url, &url).await.unwrap_err();
        assert!(e.message.contains("cut off") || e.message.contains("error"), "{}", e.message);
        assert_eq!(left(&super::servers::lsp_dir()), 1);
        // A package for another system.
        reg.borrow_mut().cut = false;
        reg.borrow_mut().os = "aix".into();
        let e = fetch_kit(biome, &url, &url).await.unwrap_err();
        assert_eq!(e.message, "The package the registry gave is for another system.");
    });
}

#[test]
fn picks_this_systems_wheel() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let other = if cfg!(windows) { "manylinux2014_x86_64" } else { "win_amd64" };
        let reg = Rc::new(RefCell::new(Reg { wheels: vec![other.into()], ..Reg::default() }));
        let (url, _server) = registry(reg.clone()).await;
        let py = kit("pyrefly");
        let e = fetch_kit(py, &url, &url).await.unwrap_err();
        assert!(e.message.starts_with("There's no pyrefly for this system"), "{}", e.message);
        reg.borrow_mut().wheels.push(our_tag().into());
        assert_eq!(fetch_kit(py, &url, &url).await.unwrap(), "9.9.9");
        assert_eq!(std::fs::read_to_string(kit_dir("pyrefly").join(exe("pyrefly"))).unwrap(), "py");
        assert!(!kit_dir("pyrefly").join("pyrefly").is_dir());
    });
}

#[test]
fn knows_wheels_by_their_tags() {
    use super::fetch::wheel_fits;
    let ours = format!("pyrefly-1-py3-none-{}.whl", our_tag());
    assert!(wheel_fits(&ours));
    assert!(!wheel_fits("pyrefly-1-py3-none-win32.whl"));
    assert!(!wheel_fits("pyrefly-1-py3-none-musllinux_1_2_s390x.whl"));
    assert!(!wheel_fits("pyrefly-1.tar.gz"));
}
