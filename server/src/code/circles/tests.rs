// What a model on this computer is told or refused while it works. Each row: a call as the hooks see it, and the note
// expected on it (None: nothing said).
use super::circles;
use crate::base::*;

type Call = (&'static str, Value, bool, Option<&'static str>);
fn run(name: &str, asked: &str, calls: Vec<Call>, attended: bool) -> usize {
    let w = circles(Some(asked), attended);
    let mut wrong = 0;
    for (n, (tool, input, fails, expect)) in calls.into_iter().enumerate() {
        let b = w.before(tool, &input, None);
        let a = if b.as_ref().is_some_and(|b| b.deny) { None } else { w.after(tool, &input, fails, None) };
        let got = b.or(a).map(|x| x.note);
        let ok = match (expect, &got) {
            (Some(e), Some(g)) => crate::base::re::build(e).is_match(g),
            (None, None) => true,
            _ => false,
        };
        if !ok {
            wrong += 1;
            eprintln!("WRONG {name}, call {} ({tool}): {got:?}", n + 1);
        }
    }
    wrong
}
fn edit() -> Call {
    ("Edit", json!({ "file_path": "src/a.ts" }), false, None)
}

#[test]
fn what_it_is_told() {
    let mut wrong = 0;
    // The detour seen on 2026-12-12: after a right edit, install, start the app, open the browser, end Edge by name.
    wrong += run(
        "detour",
        "Add a tick box to Settings",
        vec![
            ("Grep", json!({ "pattern": "x" }), false, None),
            edit(),
            ("Bash", json!({ "command": "npm run typecheck 2>&1 | tail -20" }), true, None),
            ("Bash", json!({ "command": "npm ci --no-audit" }), false, Some("Not asked for.*install")),
            ("Bash", json!({ "command": "npm ci --no-audit" }), false, None),
            (
                "Bash",
                json!({ "command": "npm run dev", "run_in_background": true }),
                false,
                Some("Not asked for.*server"),
            ),
            (
                "mcp__archmarshal__browser_open",
                json!({ "url": "http://127.0.0.1:5516" }),
                true,
                Some("Not asked for.*browser"),
            ),
            ("Bash", json!({ "command": "taskkill //IM msedge.exe //F" }), false, Some("end programs by name")),
        ],
        true,
    );
    // Asked for in the message: run as it comes.
    wrong += run(
        "asked",
        "Add a tick box to Settings and check it in the browser",
        vec![edit(), ("mcp__archmarshal__browser_open", json!({ "url": "http://127.0.0.1:5516" }), false, None)],
        true,
    );
    wrong += run(
        "asked install",
        "Install zod and use it in src/a.ts",
        vec![("Bash", json!({ "command": "npm install zod" }), false, None)],
        true,
    );
    // Keep going: detours are its work; ending by name is refused all the same.
    wrong += run(
        "keep going",
        "",
        vec![
            edit(),
            ("Bash", json!({ "command": "npm run dev", "run_in_background": true }), false, None),
            ("Bash", json!({ "command": "pkill node" }), false, Some("end programs by name")),
        ],
        false,
    );
    wrong += run(
        "fails between",
        "Look at the page",
        vec![
            ("mcp__archmarshal__browser_open", json!({ "url": "http://localhost:1" }), true, None),
            ("Bash", json!({ "command": "tasklist" }), false, None),
            ("mcp__archmarshal__browser_open", json!({ "url": "http://localhost:2" }), true, None),
            ("Read", json!({ "file_path": "a" }), false, None),
            ("mcp__archmarshal__browser_open", json!({ "url": "http://localhost:3" }), true, Some("failed 3 times")),
        ],
        true,
    );
    assert_eq!(wrong, 0);
}

/// The rows that don't run a command (no need of code/policy).
#[test]
fn rows_of_calls() {
    let mut wrong = 0;
    let mut calls = vec![edit()];
    for n in 1..=5 {
        calls.push(("Read", json!({ "file_path": format!("f{n}") }), false, None));
    }
    calls.push(("Read", json!({ "file_path": "f6" }), false, Some("6 calls since its last change")));
    wrong += run("after change", "Change a", calls, true);
    let read = |f: &str| -> Call { ("Read", json!({ "file_path": f }), false, None) };
    wrong += run(
        "still changing",
        "Change a",
        vec![edit(), read("b"), read("c"), edit(), read("d"), read("e"), edit()],
        true,
    );
    let grep = |p: &str| -> Call { ("Grep", json!({ "pattern": p }), false, None) };
    let mut searches: Vec<Call> = (1..=5).map(|n| grep(&format!("p{n}"))).collect();
    searches.push(("Grep", json!({ "pattern": "p6" }), false, Some("6 searches in a row")));
    searches.push(("Grep", json!({ "pattern": "p1" }), false, Some("very call already")));
    wrong += run("searches", "Find it", searches, true);
    wrong += run(
        "browser asked",
        "Make the page blue",
        vec![("mcp__archmarshal__browser_open", json!({ "url": "http://localhost:1" }), false, Some("Not asked for"))],
        true,
    );
    assert_eq!(wrong, 0);
}

/// A change that's to be shown on the page (code/shown): looking is no detour then, installing still is; and it may
/// take more calls, which don't count any more once it's shown.
#[test]
fn while_a_change_is_to_be_shown() {
    let w = circles(Some("Add a tick box"), true);
    let open = json!({ "url": "http://localhost:1" });
    let call = |tool: &str, input: &Value| w.before(tool, input, None).or_else(|| w.after(tool, input, false, None));
    assert_eq!(call("Edit", &json!({ "file_path": "a.tsx" })), None);
    w.showing(true);
    assert_eq!(call("Bash", &json!({ "command": "npm run dev", "run_in_background": true })), None);
    assert_eq!(call("mcp__archmarshal__browser_open", &open), None);
    assert!(call("Bash", &json!({ "command": "npm ci" })).unwrap().deny);
    for n in 0..8 {
        assert_eq!(call("mcp__archmarshal__browser_click", &json!({ "text": n })), None);
    }
    w.showing(false);
    assert_eq!(call("mcp__archmarshal__browser_open", &open), None);
    assert_eq!(call("TaskStop", &json!({ "task_id": "x" })), None);
    assert!(!w.spent());
    // A fault is looked at before it's mended.
    let w = circles(Some("The button doesn't work"), true);
    assert_eq!(w.before("mcp__archmarshal__browser_open", &open, None), None);
}

#[test]
fn calls_read() {
    use super::calls::*;
    assert_eq!(command_of(&json!({ "command": "cd \"a b\" && ls -la" })), "ls -la");
    assert_eq!(kind_of("Bash", &json!({ "command": "grep x y > out" })), Kind::Change);
    assert_eq!(kind_of("Bash", &json!({ "command": "ls 2>&1" })), Kind::Search);
    assert_eq!(kind_of("PowerShell", &json!({ "command": "Get-Content a" })), Kind::Read);
    assert_eq!(head_of("Bash", &json!({ "command": "FOO=1 \"C:\\x\\NPM.EXE\" run -x build" })), "Bash\nnpm run");
    assert_eq!(head_of("Bash", &json!({ "command": "ls -la /tmp" })), "Bash\nls");
    assert_eq!(key_of("Read", &json!({ "z": "A\\B", "a": 1 })), "Read\n{\"a\":1,\"z\":\"a/b\"}");
    assert_eq!(detour_of("Bash", &json!({ "command": "npx vite" })), Some(Detour::Serve));
    assert_eq!(detour_of("Bash", &json!({ "command": "yarn" })), Some(Detour::Install));
}

/// A long turn: nudges of long ago are forgotten, and a file or folder that isn't there is only a wrong guess. (Seen
/// on 2026-12-20: 226 calls on six faults, ended by two searches in a folder that wasn't there.)
#[test]
fn a_long_turn_isnt_ended_for_little() {
    let leak = |s: String| -> &'static str { Box::leak(s.into_boxed_str()) };
    let grep =
        |n: usize, fails: bool, note| -> Call { ("Grep", json!({ "pattern": leak(format!("p{n}")) }), fails, note) };
    let read =
        |n: usize, fails: bool| -> Call { ("Read", json!({ "file_path": leak(format!("f{n}.ts")) }), fails, None) };
    let mut calls = vec![];
    for round in 0..3 {
        calls.extend((0..5).map(|n| grep(round * 10 + n, false, None)));
        calls.push(grep(round * 10 + 5, false, Some("6 searches in a row")));
        calls.extend((0..31).map(|n| read(round * 100 + n, false)));
    }
    // (Three files that aren't there, with other calls between: no word. Two failed searches in a row: to look first,
    // not to stop.)
    for n in 0..3 {
        calls.extend([read(900 + n, true), read(950 + n, false)]);
    }
    calls.extend([grep(990, true, None), grep(991, true, Some("Failed twice in a row"))]);
    assert_eq!(run("long", "fix these six things", calls, true), 0);
}
