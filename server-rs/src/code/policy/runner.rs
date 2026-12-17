// The project's own tools besides the package managers (node, python, pip, cargo, go, dotnet, make…): the few of
// their commands that publish, install for the whole computer or change a live database are asked.
use super::args::{Opts, check_all, check_args, lower, positionals};
use super::packages::{package_manager, run_package};
use super::paths::Mode;
use super::types::{OK, St, Verdict, Word, ask, short};
use super::words::{WINDOW, one_of, publishes};
use std::collections::HashSet;

fn global(args: &[Word]) -> bool {
    args.iter().any(|a| a.text == "-g" || a.text == "--global")
}

/// The other programs of the project's own kind (node, python, cargo, make…): a few of their commands reach further.
pub(super) fn runner(name: &str, args: &[Word], st: &St) -> Verdict {
    let words = positionals(args, "");
    let sub = lower(words.first().copied());
    let second = lower(words.get(1).copied());
    let (sub, second) = (sub.as_str(), second.as_str());
    let mut skip = HashSet::new();
    let no = |what: &str| {
        let more = if !second.is_empty() && !second.starts_with('.') {
            format!(" {}", short(second, 30))
        } else {
            String::new()
        };
        ask(format!("{what} ({name} {sub}{more})."))
    };
    // (args.indexOf(words[0]) + 1: what comes after the subcommand.)
    let after_sub = || words.first().and_then(|w| args.iter().position(|a| std::ptr::eq(a, *w))).map_or(0, |n| n + 1);
    if one_of("npm pnpm yarn bun", name)
        && (name != "bun" || !args.iter().any(|a| one_of("-e --eval -p --print", &a.text)))
    {
        return package_manager(name, args, st);
    }
    if one_of("npx bunx pnpx uvx", name) {
        return run_package(name, args, st);
    }
    // Code given on the line (node -e "…"): the project's own language, as its scripts are. Not read here.
    let python = one_of("python python3 py", name);
    let code = |t: &str| match name {
        "php" => t == "-r",
        _ if python => t == "-c",
        _ => one_of("-e --eval -p --print -pe", t),
    };
    for (n, a) in args.iter().enumerate() {
        if !a.quoted && code(&a.text) {
            skip.insert(n + 1);
        }
    }
    if name == "deno" && sub == "eval" {
        let from = after_sub();
        skip.extend(from..args.len());
    }
    if python && let Some(at) = args.iter().position(|a| a.text == "-m") {
        let module = lower(args.get(at + 1));
        if module == "pip" {
            return runner("pip", args.get(at + 2..).unwrap_or(&[]), st);
        }
        if module == "webbrowser" {
            return ask(format!("{WINDOW}."));
        }
        skip.insert(at + 1);
    }
    if name == "pip" || name == "pip3" {
        if sub == "config" {
            return no("It changes pip's settings for the whole computer");
        }
        if args.iter().any(|a| {
            crate::re!(r"^--(index-url|extra-index-url|trusted-host|break-system-packages)\b|^-i$").is_match(&a.text)
        }) {
            return ask("It points pip at another server, or installs over the computer's own Python.");
        }
    }
    if name == "cargo" && one_of("publish login logout yank owner install uninstall", sub) {
        return no("It publishes, signs in, or installs for the whole computer");
    }
    if name == "go" && (sub == "install" || (sub == "env" && args.iter().any(|a| a.text == "-w"))) {
        return no("It installs or sets something for the whole computer");
    }
    if name == "dotnet"
        && ((sub == "nuget" && second == "push")
            || sub == "workload"
            || sub == "dev-certs"
            || (sub == "tool" && global(args)))
    {
        return no("It publishes, or changes the computer itself");
    }
    if name == "uv"
        && (one_of("publish self", sub)
            || (sub == "tool" && second != "run" && second != "list")
            || (sub == "python" && one_of("install uninstall", second)))
    {
        return no("It publishes, or installs for the whole computer");
    }
    if name == "uv" && sub == "pip" {
        return runner("pip", &args[after_sub()..], st);
    }
    if name == "poetry" && one_of("publish self config", sub) {
        return no("It publishes, or changes the computer's own setup");
    }
    if name == "gem" && one_of("install uninstall update push signin signout owner yank", sub) {
        return no("It publishes, or installs for the whole computer");
    }
    if name == "deno" && (one_of("publish upgrade deploy uninstall", sub) || (sub == "install" && global(args))) {
        return no("It publishes, or installs for the whole computer");
    }
    if name == "composer" && (one_of("global self-update", sub) || global(args)) {
        return no("It installs or sets something for the whole computer");
    }
    if name == "playwright" && sub == "install-deps" {
        return no("It installs system packages");
    }
    if one_of("make ninja gradle gradlew mvn mvnw rake turbo nx", name) {
        let makes = one_of("make ninja", name);
        let target =
            words.iter().find(|w| publishes(&w.text) || (makes && crate::re!(r"^(un)?install$").is_match(&w.text)));
        if let Some(target) = target {
            return ask(format!(
                "By its name, the target \"{}\" publishes, deploys or installs for the whole computer.",
                short(&target.text, 30)
            ));
        }
    }
    if name == "cmake" && args.iter().any(|a| a.text == "--install") {
        return ask("It installs for the whole computer (cmake --install).");
    }
    if one_of("prisma drizzle-kit sequelize knex typeorm alembic", name)
        && publishes(&words.iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" "))
    {
        return ask(format!("By its name, this {name} command changes a live database."));
    }
    if one_of("sqlite3 tar unzip zip 7z", name) {
        return check_all(args, Mode::Write, st).unwrap_or(OK);
    }
    check_args(args, Mode::Write, st, &Opts { skip, ..Default::default() }).unwrap_or(OK)
}
