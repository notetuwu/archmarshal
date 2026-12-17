// Plan mode: only what reads runs. Why a program isn't only a look (not_a_look); git's looks are in git_looks.rs.
// Paths are checked as in "Edit automatically", where reading goes anywhere but what's guarded.
//
// A plan is made by looking: listing, reading and searching files, and git's own looks. What would change something
// (files, the repository, the computer), run the project's tools, start or end programs, or reach the network, waits
// for the plan's approval; and so does what can't be read with certainty.
use super::args::{lower, positionals};
use super::git_looks::git_looks;
use super::types::{Shell, St, Verdict, Word, changes, short, unsure};
use super::words::{ASKED, DELETES, LOOKS, NET, NOOP, READ, RUN, TEXT, WINDOW, WRITE, asks_only, one_of};

fn lower_first(s: &str) -> String {
    let mut c = s.chars();
    c.next().map_or(String::new(), |f| f.to_lowercase().collect::<String>() + c.as_str())
}

/// Plan mode: why a program isn't a look (None: it only reads, and goes on to have its paths checked).
pub(super) fn not_a_look(name: &str, dir: bool, args: &[Word], st: &St) -> Option<Verdict> {
    let has = |re: &regex::Regex| args.iter().any(|a| !a.quoted && re.is_match(&super::ci(&a.text)));
    if dir {
        return Some(unsure(&format!(
            "it runs a program or script by its path ({}), which can do anything",
            short(name, 40)
        )));
    }
    if one_of(
        "nohup command exec winpty nice stdbuf call builtin setsid env cross-env cross-env-shell dotenv timeout xargs",
        name,
    ) {
        return None; // (judged as what they pass on)
    }
    if one_of("bash sh zsh dash cmd powershell pwsh", name) {
        return None; // (judged as the commands they're given; a script is refused in own())
    }
    if name == "git" {
        return git_looks(args);
    }
    if NOOP.contains(name) || TEXT.contains(name) || LOOKS.contains(name) {
        return None;
    }
    if name == "find" && st.shell != Shell::Cmd {
        // (-exec: judged as what it runs)
        return has(crate::re!(r"^-(delete|fprint0?|fprintf|fls)$"))
            .then(|| changes("find -delete or -fprint changes files"));
    }
    if one_of("grep egrep fgrep rg ag ack findstr select-string", name) || (name == "sls" && st.shell == Shell::Ps) {
        return None;
    }
    if name == "sed" {
        let in_place = args.iter().any(|a| {
            !a.quoted
                && crate::re!(r"^(-[a-zA-Z]*i|--in-place)").is_match(&a.text)
                && !crate::re!(r"^-(e|n|E|r|s|z|u)+$").is_match(&a.text)
        });
        return in_place.then(|| changes("sed -i changes the file in place"));
    }
    if name == "awk" || name == "gawk" {
        return has(crate::re!(r"^-i$|^--include$")).then(|| unsure("awk -i loads a program"));
    }
    if name == "sort" || name == "uniq" {
        return has(crate::re!(r"^(-o|--output)(=|$)")).then(|| changes(&format!("{name} -o writes a file")));
    }
    if name == "tee" || name == "tee-object" {
        return Some(changes(&format!("{name} writes a file")));
    }
    if name == "wmic" {
        let looks = lower(args.first()) == "process"
            && has(crate::re!(r"(?i)^get$"))
            && !has(crate::re!(r"(?i)^(call|delete|create|set)$"));
        return (!looks).then(|| unsure("wmic can change the computer"));
    }
    if READ.contains(name) {
        return None;
    }
    // The project's tools: only their version, help, or what's installed.
    if RUN.contains(name) {
        let words = positionals(args, "");
        let first = lower(words.first().copied());
        if args.len() == 1 && asks_only(&args[0].text) {
            return None;
        }
        if one_of("npm pnpm yarn bun", name)
            && one_of("ls list ll la why explain -v --version", &first)
            && !has(crate::re!(r"^(-g|--global)$"))
        {
            return None;
        }
        if (name == "pip" || name == "pip3") && one_of("list show freeze", &first) {
            return None;
        }
        if name == "cargo" && one_of("tree metadata --version", &first) {
            return None;
        }
        return Some(changes(&format!(
            "{name} runs the project's tools (a build, a test, an install or a script), which can change things"
        )));
    }
    if WRITE.contains(name) {
        let what = if DELETES.contains(name) { "deletes" } else { "changes or makes" };
        return Some(changes(&format!("{name} {what} files")));
    }
    if one_of("curl wget invoke-webrequest iwr invoke-restmethod irm ping", name) || ASKED.get(name) == Some(&NET) {
        return Some(changes(&format!("{name} reaches the network")));
    }
    if one_of("start start-process saps", name) || ASKED.get(name) == Some(&WINDOW) {
        return Some(changes(&format!("{name} starts a program or opens a window")));
    }
    if one_of("kill taskkill stop-process spps pkill killall", name) {
        return Some(changes(&format!("{name} ends programs")));
    }
    if name == "docker" || name == "docker-compose" {
        return Some(changes("docker starts, changes or reaches containers"));
    }
    if name == "set" || name == "export" || name == "setlocal" {
        return args.is_empty().then(|| unsure("it shows every setting of the environment, which can hold keys"));
    }
    if let Some(why) = ASKED.get(name) {
        return Some(changes(&format!("{name}: {}", lower_first(why))));
    }
    Some(unsure(&format!("\"{}\" isn't a program known to only read", short(name, 40))))
}
