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

/// The locks Windows reports on a running process, read from outside: its token's integrity (the RID: 0x1000 low,
/// 0x2000 medium), whether it's in an AppContainer, restricted, in a job, and its mitigations' flags.
#[cfg(windows)]
fn locks_of(pid: u32) -> Value {
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::Security::*;
    use windows::Win32::System::JobObjects::IsProcessInJob;
    use windows::Win32::System::Threading::*;
    unsafe {
        let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).unwrap();
        let mut t = HANDLE::default();
        OpenProcessToken(p, TOKEN_QUERY, &mut t).unwrap();
        let mut buf = [0u8; 256];
        let mut n = 0u32;
        let mut info = |class| {
            GetTokenInformation(t, class, Some(buf.as_mut_ptr().cast()), buf.len() as u32, &mut n).unwrap();
            buf
        };
        let container = u32::from_ne_bytes(info(TokenIsAppContainer)[..4].try_into().unwrap());
        let restricted = u32::from_ne_bytes(info(TokenIsRestricted)[..4].try_into().unwrap());
        let label = info(TokenIntegrityLevel);
        let sid = (*label.as_ptr().cast::<TOKEN_MANDATORY_LABEL>()).Label.Sid;
        let rid = *GetSidSubAuthority(sid, u32::from(*GetSidSubAuthorityCount(sid)) - 1);
        let mut in_job = windows::core::BOOL(0);
        IsProcessInJob(p, None, &mut in_job).unwrap();
        let policy = |which| {
            let mut f = 0u32;
            GetProcessMitigationPolicy(p, which, (&raw mut f).cast(), 4).map_or(u32::MAX, |()| f)
        };
        let v = json!({
            "integrity": rid, "appContainer": container == 1, "restricted": restricted == 1, "inJob": in_job.as_bool(),
            "noChildren": policy(ProcessChildProcessPolicy) & 1, "noDynamicCode": policy(ProcessDynamicCodePolicy) & 1,
            "noExtensionPoints": policy(ProcessExtensionPointDisablePolicy) & 1,
            "microsoftSignedOnly": policy(ProcessSignaturePolicy) & 1,
        });
        let _ = CloseHandle(t);
        let _ = CloseHandle(p);
        v
    }
}

/// The real locked program (`archmarshal --locked guest`, as Archmarshal starts it for the share server) runs under the
/// locks the probe above found holding: the same start_as, and Windows reports them on it.
#[cfg(windows)]
#[test]
#[ignore = "needs ARCHMARSHAL_EXE"]
fn the_real_guest_program_runs_locked() {
    task::run(async {
        let exe = std::env::var("ARCHMARSHAL_EXE").expect("ARCHMARSHAL_EXE: a built archmarshal.exe");
        TEST_EXE.set(Some(exe.into()));
        let p = start_locked(Program::Guest, LockOpts { memory: 512 }).await.unwrap();
        sleep(300).await;
        assert!(p.running(), "it runs, waiting on its pipes");
        let v = locks_of(p.pid);
        eprintln!("guest: {v}");
        let want = json!({
            "integrity": 0x1000, "appContainer": true, "restricted": true, "inJob": true, "noChildren": 1,
            "noDynamicCode": 1, "noExtensionPoints": 1, "microsoftSignedOnly": 1,
        });
        assert_eq!(v, want);
        assert_eq!(locks_of(std::process::id())["integrity"], 0x2000, "and Archmarshal itself not (medium)");
        p.kill();
        p.ended().await;
    });
}
