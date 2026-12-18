// Updates: the swap scripts as the Node version wrote them (so either version can update to the other), and the routes
// of a copy that isn't the installed one.
use super::swap::{Swap, sh_script, windows_script};
use crate::base::{reply, task};

fn swap(mac: bool) -> Swap {
    Swap {
        log: "/d/logs/update.log".into(),
        target: "/opt/Archmarshal".into(),
        home: "/opt/Archmarshal".into(),
        items: vec![("/opt/.archmarshal-update/x/archmarshal".into(), "/opt/Archmarshal/archmarshal".into())],
        failed: "/d/logs/update-failed.txt".into(),
        start: "/opt/Archmarshal/archmarshal".into(),
        stage: "/opt/.archmarshal-update".into(),
        pid: 4242,
        mac,
    }
}

#[test]
fn the_swap_scripts() {
    let sh = sh_script(&swap(false));
    let lines: Vec<&str> = sh.lines().collect();
    assert_eq!(lines[0], "exec >> '/d/logs/update.log' 2>&1");
    assert_eq!(lines[2], "while kill -0 4242 2>/dev/null; do sleep 0.2; done");
    assert!(sh.contains("'/opt/Archmarshal/archmarshal' --no-window &"));
    assert!(!sh.contains("xattr"), "only on macOS");
    assert!(sh_script(&swap(true)).contains("xattr -dr com.apple.quarantine '/opt/Archmarshal'"));
    let ps = windows_script(&swap(false));
    assert!(ps.contains("\r\n") && !ps.contains("@@"), "every blank filled, lines joined as Windows reads them");
    assert!(ps.contains("$next = @(4242)"));
    assert!(ps.contains("Start-Process -FilePath '/opt/Archmarshal/archmarshal' -ArgumentList '--no-window'"));
    assert!(
        ps.contains("$from = @('/opt/.archmarshal-update/x/archmarshal'); $to = @('/opt/Archmarshal/archmarshal')")
    );
}

#[test]
fn a_copy_run_from_source_doesnt_update() {
    let _data = crate::store::testing::folder();
    // (Not what the environment says: a shell of the installed app passes on that it's packaged.)
    super::state::FAKE.set(Some(super::state::Fake { version: "0.12.0".into(), ..Default::default() }));
    task::run(async {
        let (l, port) = crate::base::serve::listen_free(20_500, 300).await.unwrap();
        let _s = crate::base::serve::Server::start(
            l,
            crate::base::Rc::new(|req| {
                Box::pin(async move {
                    super::handle_update(&req).await.ok().flatten().unwrap_or_else(|| reply::json(404, &()))
                })
            }),
        );
        let at = format!("http://127.0.0.1:{port}");
        let c = crate::base::client::http();
        let v: serde_json::Value = c.get(format!("{at}/api/update")).send().await.unwrap().json().await.unwrap();
        assert_eq!(v["packaged"], false);
        assert_eq!(v["status"]["phase"], "idle");
        let r = c.post(format!("{at}/api/update/install")).send().await.unwrap();
        assert_eq!(r.status(), 400);
        let v: serde_json::Value = r.json().await.unwrap();
        assert_eq!(v["error"], "There's no update this copy can install by itself.");
        assert_eq!(c.get(format!("{at}/api/update/nothing")).send().await.unwrap().status(), 404);
    });
}
