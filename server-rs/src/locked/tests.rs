// The locks hold: a probe started locked as the real helpers are (this test program itself, running only `probe`)
// tries to read the person's files, write anywhere, start a program and connect out, and every one of them fails.
use super::*;
use crate::base::task;
use tokio::io::AsyncReadExt;

const MARK: &str = "locked-probe-marker";

/// The probe: does nothing unless started as one (its arguments: the mark, a file of the person's, folders to try to
/// write in, a port to connect to).
#[test]
fn probe() {
    let args: Vec<String> = std::env::args().collect();
    let Some(i) = args.iter().position(|a| a == MARK) else { return };
    let (secret, port) = (&args[i + 1], &args[i + 2]);
    let mut out = serde_json::Map::new();
    out.insert("read".into(), json!(std::fs::read(secret).is_ok()));
    out.insert("list".into(), json!(std::fs::read_dir(std::path::Path::new(secret).parent().unwrap()).is_ok()));
    let mut wrote = vec![];
    for dir in &args[i + 3..] {
        let f = std::path::Path::new(dir).join(format!("locked-probe-{}.txt", std::process::id()));
        if std::fs::write(&f, b"x").is_ok() {
            wrote.push(dir.clone());
            let _ = std::fs::remove_file(&f);
        }
    }
    out.insert("wrote".into(), json!(wrote));
    let root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
    let cmd = if cfg!(windows) { format!("{root}\\System32\\cmd.exe") } else { "/bin/sh".into() };
    out.insert(
        "started".into(),
        json!(
            std::process::Command::new(&cmd).arg(if cfg!(windows) { "/c" } else { "-c" }).arg("exit").status().is_ok()
        ),
    );
    let addr: std::net::SocketAddr = format!("127.0.0.1:{port}").parse().unwrap();
    let connected = std::net::TcpStream::connect_timeout(&addr, std::time::Duration::from_secs(3)).is_ok();
    out.insert("connected".into(), json!(connected));
    out.insert("listened".into(), json!(std::net::TcpListener::bind("127.0.0.1:0").is_ok()));
    out.insert("env".into(), json!(std::env::vars().collect::<std::collections::BTreeMap<_, _>>()));
    println!("PROBE {}", serde_json::Value::Object(out));
}

#[test]
fn the_locks_hold() {
    task::run(async {
        let data = crate::store::testing::folder();
        let secret = data.path().join("secret.txt");
        std::fs::write(&secret, b"the person's own").unwrap();
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port().to_string();
        let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).unwrap_or_default();
        let mut dirs = vec![files::text(data.path()), files::text(std::env::temp_dir()), home.clone()];
        if cfg!(windows) {
            dirs.push(format!("{home}\\AppData\\LocalLow"));
            dirs.push("C:\\Users\\Public".into());
            dirs.push(std::env::var("SystemRoot").map(|r| format!("{r}\\Temp")).unwrap_or_default());
            // (The box's own folder, which an AppContainer may write in: the restricted token may not.)
            let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
            dirs.push(format!("{local}\\Packages\\archmarshal.locked\\AC"));
            dirs.push(format!("{local}\\Packages\\archmarshal.locked\\AC\\Temp"));
        } else {
            dirs.push("/tmp".into());
        }
        let exe = std::env::current_exe().unwrap();
        let secret_s = files::text(&secret);
        let mut args =
            vec!["--exact", "locked::tests::probe", "--nocapture", "--test-threads=1", MARK, &secret_s, &port];
        args.extend(dirs.iter().map(String::as_str));
        let p = start_as(&exe, &args, "probe", LockOpts { memory: 128 }).unwrap();
        assert_eq!(locked_low(), Some(cfg!(any(windows, target_os = "linux"))));
        let (_input, mut output) = p.pipes().unwrap();
        let mut said = String::new();
        let read = tokio::time::timeout(std::time::Duration::from_secs(60), output.read_to_string(&mut said)).await;
        assert!(read.is_ok(), "the probe didn't end");
        p.ended().await;
        let line = said
            .lines()
            .find_map(|l| l.find("PROBE ").map(|i| &l[i + 6..]))
            .unwrap_or_else(|| panic!("no answer: {said}"));
        let v: Value = serde_json::from_str(line).unwrap();
        eprintln!("probe: {v}");
        assert_eq!(v["read"], false, "it read the person's file");
        assert_eq!(v["list"], false, "it listed the person's folder");
        assert_eq!(v["wrote"], json!([]), "it wrote");
        assert_eq!(v["started"], false, "it started a program");
        assert_eq!(v["connected"], false, "it connected out");
        let env: Vec<&String> = v["env"].as_object().unwrap().keys().collect();
        if cfg!(windows) {
            // (LOCALAPPDATA, TEMP and TMP are the box's own folder, set by Windows: not the person's.)
            assert_eq!(env, ["LOCALAPPDATA", "SystemRoot", "TEMP", "TMP"]);
            assert!(js::text(&v["env"]["TEMP"]).contains("\\Packages\\archmarshal.locked\\"), "{}", v["env"]);
        } else {
            assert!(env.is_empty(), "{env:?}");
        }
        drop(listener);
    });
}
