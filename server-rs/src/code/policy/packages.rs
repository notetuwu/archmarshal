// Package managers (npm, pnpm, yarn, bun), what runs a package's program (npx and its like), and Docker: what
// of theirs stays in the project and what publishes, signs in or reaches the computer itself.
use super::args::{check_all, lower, positionals};
use super::judge_text::judge_text;
use super::paths::Mode;
use super::program::program;
use super::types::{OK, St, Verdict, Word, ask};
use super::words::{WINDOW, one_of, publishes};

/// npm, pnpm, yarn, bun.
pub(super) fn package_manager(name: &str, args: &[Word], st: &St) -> Verdict {
    let words = positionals(args, "--prefix -C --cwd --dir --filter -F -w --workspace --registry --cache --userconfig");
    let sub = lower(words.first().copied());
    let second = lower(words.get(1).copied());
    let sub = sub.as_str();
    if args.iter().any(|a| one_of("-g --global --location=global", &a.text)) || (name == "yarn" && sub == "global") {
        return ask("It installs something for the whole computer, not just the project.");
    }
    if one_of(
        "publish login logout adduser add-user token owner access unpublish deprecate dist-tag star profile team org hook whoami link unlink upgrade self-update",
        sub,
    ) && !(sub == "upgrade" && name != "bun")
    {
        return ask(format!("It publishes, signs in or changes the computer's own setup ({name} {sub})."));
    }
    if one_of("bugs docs repo home fund", sub) && name == "npm" {
        return ask(format!("{WINDOW} ({name} {sub})."));
    }
    if (sub == "config" || sub == "set" || sub == "c") && !one_of("get list ls", &second) {
        return ask(format!("It changes {name}'s settings for the whole computer."));
    }
    if args.iter().any(|a| crate::re!(r"^--(registry|userconfig|globalconfig)\b").is_match(&a.text)) {
        return ask(format!("It points {name} at another server or settings file."));
    }
    if sub == "exec" || sub == "dlx" || sub == "x" {
        // (args.indexOf(words[0]): the first word that is the same object.)
        let at = args.iter().position(|a| std::ptr::eq(a, words[0])).map_or(0, |n| n + 1);
        return run_package(name, &args[at..], st);
    }
    let script = if sub == "run" || sub == "run-script" { second.as_str() } else { sub };
    if publishes(script) {
        return ask(format!("By its name, the project's script \"{script}\" publishes or deploys."));
    }
    check_all(args, Mode::Write, st).unwrap_or(OK)
}

/// npx and its like: a package's program, fetched if need be. Judged as the program it is.
pub(super) fn run_package(_name: &str, args: &[Word], st: &St) -> Verdict {
    let mut i = 0;
    while i < args.len() {
        let t = args[i].text.as_str();
        if args[i].quoted || !t.starts_with('-') {
            break;
        }
        if t == "--" {
            i += 1;
            break;
        }
        if t == "-c" || t == "--call" {
            return args.get(i + 1).map_or(OK, |w| judge_text(&w.text, &st.deeper()));
        }
        if one_of("-p --package --from --with --python", t) {
            i += 1;
        }
        i += 1;
    }
    if i >= args.len() {
        return OK;
    }
    let inner = &args[i..];
    // (Its version is left out: "create-vite@latest", "@scope/pkg@1".)
    let t = inner[0].text.as_str();
    let pkg = match t.char_indices().skip(1).find(|&(at, c)| c == '@' && !t[at..].contains('/')) {
        Some((at, _)) => &t[..at],
        None => t,
    };
    let first = inner[0].with_text(pkg.to_lowercase());
    program(&first, &inner[1..], &St { loose: true, ..st.clone() }, None)
}

pub(super) fn docker(args: &[Word], st: &St) -> Verdict {
    let words = positionals(args, "-f --file -p --project-name --context -H --host --env-file --project-directory");
    let sub = lower(words.first().copied());
    let second = lower(words.get(1).copied());
    let sub = sub.as_str();
    if args.iter().any(|a| one_of("-H --host --context", &a.text)) {
        return ask("It talks to Docker on another computer.");
    }
    if one_of("push login logout", sub)
        || (sub == "compose" && second == "push")
        || (sub == "buildx" && args.iter().any(|a| a.text == "--push"))
    {
        return ask(format!("It publishes to or signs in at a server (docker {sub})."));
    }
    if sub == "run" || sub == "create" || (sub == "compose" && second == "run") {
        if args.iter().any(|a| {
            crate::re!(r"^(-v|--volume|--mount|--privileged|--cap-add|--device|--pid|--network=host|--net=host|--userns|--security-opt)").is_match(&a.text)
                || a.text == "--network"
                || a.text == "--net"
        }) {
            return ask("It gives a container this computer's own files or network.");
        }
        return OK;
    }
    if one_of(
        "ps images logs build compose stop start restart rm rmi inspect version info pull exec top stats port network volume container image system buildx tag",
        sub,
    ) || sub.is_empty()
    {
        return if sub == "system" || (sub == "volume" && second == "prune") {
            ask("It clears away Docker's data for every project.")
        } else {
            check_all(args, Mode::Write, st).unwrap_or(OK)
        };
    }
    ask(format!("\"docker {sub}\" isn't a Docker command this mode knows, so it asks first."))
}
