// Archmarshal's own tools for its apps, terminals, web search and skills, without a model: the functions are called
// with what a model might send, and the person's answer is a stub yes or no. (tests/own-machine.test.ts)
//
// What is real: terminals (shells on this computer, harmless commands in a folder of the test's own), and an app
// (examples/hello-app on a free port, started hidden and ended by its process id). What is stubbed: Docker (nothing
// is asked of the real one), the skills directory and GitHub. Nothing connects over SSH.
mod apps;
mod skills;
mod terminals;
mod websearch;

use crate::own::Kind;
use crate::own::tools::{Risk, all_tools, own_tools};

const MINE: &[&str] = &[
    "apps_list",
    "app_start",
    "app_stop",
    "app_restart",
    "app_add",
    "app_remove",
    "terminals_list",
    "terminal_open",
    "terminal_keep",
    "terminal_run",
    "terminal_read",
    "search_engine_status",
    "search_engine_start",
    "search_engine_setup",
    "search_engine_stop",
    "skills_list",
    "skill_show",
    "skill_switch",
    "skills_browse",
    "skill_add",
    "skill_write",
];

/// The message of a refusal (and that nothing was asked meanwhile).
pub(super) async fn refused(
    asked: &crate::own::testing::Asked,
    f: impl std::future::Future<Output = crate::base::Res<crate::own::tools::OwnResult>>,
    expect: &str,
) {
    let n = asked.len();
    match f.await {
        Ok(r) => panic!("not refused ({expect}): {}", r.text),
        Err(e) => assert!(
            crate::base::re::build(expect).is_match(&e.message) && asked.len() == n,
            "{expect}: {}{}",
            e.message,
            if asked.len() != n { " (and it was asked)" } else { "" }
        ),
    }
}

#[test]
fn what_each_kind_of_chat_is_given() {
    let all = all_tools();
    let names: Vec<&str> = all.iter().map(|t| t.name).collect();
    let mut seen = std::collections::HashSet::new();
    assert!(names.iter().all(|n| seen.insert(*n)), "tool names are unique");
    assert!(MINE.iter().all(|n| names.contains(n)), "every tool of the group is there");
    let of = |k: Kind| own_tools(k).iter().map(|t| t.name).collect::<Vec<_>>();
    let (code, talk, plain) = (of(Kind::Code), of(Kind::Talk), of(Kind::Chat));
    // (tests/own-machine.test.ts still says a code chat has no terminal_run; the tools since give it one for a terminal
    // the user named, refusing a new shell: run_in_a_new_shell_is_refused_in_code below.)
    assert!(
        ["terminals_list", "terminal_keep", "terminal_open", "terminal_run", "terminal_read"]
            .iter()
            .all(|n| code.contains(n)),
        "a code chat sees the terminals"
    );
    assert!(
        !talk.contains(&"skill_add")
            && !talk.contains(&"skill_write")
            && [&plain, &code].iter().all(|l| l.contains(&"skill_add") && l.contains(&"skill_write")),
        "the conductor can't add or write a skill"
    );
    let ours: Vec<_> = all.iter().filter(|t| MINE.contains(&t.name)).collect();
    // (skill_write alone takes a skill's text: the question shows all of it, tested in skills.rs.)
    let bad = crate::base::re::build(
        "(?i)grant|password|secret|key|host|user|port|text|body|content|wants|models|gmail|drive",
    );
    for t in ours.iter().filter(|t| t.name != "skill_write") {
        for p in t.parameters["properties"].as_object().into_iter().flatten().map(|x| x.0) {
            assert!(!bad.is_match(p), "no tool takes grants, passwords, keys, hosts or a skill's text: {}.{p}", t.name);
        }
    }
    let mut reading: Vec<&str> = ours.iter().filter(|t| t.risk == Risk::Reads).map(|t| t.name).collect();
    reading.sort();
    let mut want = vec![
        "apps_list",
        "terminals_list",
        "terminal_read",
        "search_engine_status",
        "skills_list",
        "skill_show",
        "skills_browse",
    ];
    want.sort();
    assert_eq!(reading, want, "only reading tools are marked as reading");
}
