// The TypeScript's verdicts on thousands of commands (the tests' own, and variations of them: quoting, nesting,
// substitutions, redirects, text blocks, settings, PowerShell and cmd forms, Unicode, unclosed quotes, very long and
// hostile input), written by a script that ran judge, judgeCommand, judgeLook, endsOthers and isLocalUrl: each must
// come out the same here, without a panic, and quickly. (Left out: one the TypeScript itself takes minutes over, a
// sed script of 24,000 characters; here it's in `hostile`.)
use super::*;
use std::io::Read;
use std::time::{Duration, Instant};

fn load() -> Value {
    let mut text = String::new();
    flate2::read::GzDecoder::new(&include_bytes!("fuzz.json.gz")[..]).read_to_string(&mut text).unwrap();
    serde_json::from_str(&text).unwrap()
}

fn said(v: Verdict) -> Option<String> {
    match v {
        Verdict::Allow => None,
        Verdict::Ask { why, program: None } => Some(why),
        Verdict::Ask { why, program: Some(p) } => Some(format!("{why}\u{0}{p}")),
    }
}

#[test]
fn as_the_typescript() {
    let data = load();
    let why: Vec<&str> = data["why"].as_array().unwrap().iter().map(|w| w.as_str().unwrap()).collect();
    let expected =
        |n: &Value| -> Option<String> { usize::try_from(n.as_i64().unwrap()).ok().map(|n| why[n].to_string()) };
    let (k, e, p) = (keep(), edits(), plan());
    let mut bad = Vec::new();
    let mut slowest = (Duration::ZERO, String::new());
    let cmds = data["cmds"].as_array().unwrap();
    for (c, r) in cmds.iter().zip(data["res"].as_array().unwrap()) {
        let c = c.as_str().unwrap();
        let t = Instant::now();
        let mut got = Vec::new();
        for sh in [Shell::Bash, Shell::Ps] {
            got.push(said(judge_command(c, sh, &k, None)));
            got.push(said(judge_command(c, sh, &e, None)));
            let tool = if sh == Shell::Ps { "PowerShell" } else { "Bash" };
            got.push(judge_look(tool, &json!({ "command": c }), &p));
        }
        for sh in [Shell::Bash, Shell::Ps, Shell::Cmd] {
            got.push(ends_others(c, sh));
        }
        if t.elapsed() > slowest.0 {
            slowest = (t.elapsed(), crate::base::js::cut(c, 60).to_string());
        }
        for (n, g) in got.iter().enumerate() {
            let want = expected(&r[n]);
            if *g != want {
                bad.push(format!("{c:?} #{n}\n   rust: {g:?}\n   ts:   {want:?}"));
            }
        }
    }
    for t in data["tools"].as_array().unwrap() {
        let tool = t[0].as_str().unwrap();
        for (n, ctx) in [(2, &k), (3, &e)] {
            let (g, want) = (said(judge(tool, &t[1], ctx)), expected(&t[n]));
            if g != want {
                bad.push(format!("{tool} {} #{n}\n   rust: {g:?}\n   ts:   {want:?}", t[1]));
            }
        }
    }
    for u in data["local"].as_array().unwrap() {
        if is_local_url(u[0].as_str().unwrap()) != u[1].as_bool().unwrap() {
            bad.push(format!("is_local_url({})", u[0]));
        }
    }
    eprintln!("{} commands; the slowest took {:?}: {:?}", cmds.len(), slowest.0, slowest.1);
    let n = bad.len();
    bad.truncate(60);
    assert!(n == 0, "{n} differ:\n{}", bad.join("\n"));
}

/// What the TypeScript itself is slow on is quick here.
#[test]
fn hostile() {
    let (k, e, p) = (keep(), edits(), plan());
    let inputs = [
        format!("sed {}", "s/s/s/".repeat(4000)),
        format!("sed {}", "s/s/s/".repeat(5000)),
        format!("awk '{}'", "s/a/".repeat(7000)),
        "$(".repeat(14_000),
        format!("echo {}", "$(cat <<'EOF'\n".repeat(2500)),
        "<<'X'".repeat(6000),
        format!("x {}", "<<EOF".repeat(6000)),
        format!("{}ls", "bash -c \"".repeat(3000)),
    ];
    for c in &inputs {
        let t = Instant::now();
        for sh in [Shell::Bash, Shell::Ps, Shell::Cmd] {
            judge_command(c, sh, &k, None);
            judge_command(c, sh, &e, None);
            judge_look("Bash", &json!({ "command": c }), &p);
            ends_others(c, sh);
        }
        assert!(t.elapsed() < Duration::from_secs(3), "{:?}: {:?}", crate::base::js::cut(c, 40), t.elapsed());
    }
}
