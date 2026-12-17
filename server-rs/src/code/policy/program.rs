// One program with what it's given: plan mode's refusals first, then the wrappers, the programs with rules of
// their own (git, shells, the network, ending programs, Docker), the readers, and what reads, writes or runs.
use super::args::{
    Opts, block, check_all, check_args, check_deletes, is_flag, lower, positionals, program_of, skip_values,
};
use super::git::git;
use super::net::{fetcher, github};
use super::packages::docker;
use super::paths::{Mode, is_local_url};
use super::plan::not_a_look;
use super::readers::reader;
use super::runner::runner;
use super::shells::{killer, own, shell};
use super::types::{OK, Seg, Shell, St, Verdict, Word, ask, ask_program, short};
use super::words::{ASKED, COPIES, DELETES, DEPLOY, NET, NOOP, READ, RUN, SLASH, SYSTEM, TEXT, WRITE, one_of};
use super::wrappers::wrapper;

/// One program with what it's given. `seg`: the part of the command it is (None when it came out of a wrapper).
pub(super) fn program(first: &Word, args: &[Word], st: &St, seg: Option<&Seg>) -> Verdict {
    let (name, dir) = program_of(first);
    if name.is_empty() {
        return OK;
    }
    let name = name.as_str();
    // (Plan mode: a program that isn't a pure reader is refused here; a reader goes on to have its paths checked
    // below.)
    if st.ctx.read_only {
        if let Some(no) = not_a_look(name, dir, args, st) {
            return no;
        }
    } else if st.ctx.trusted.iter().any(|t| t == name) {
        return check_all(args, Mode::Write, st).unwrap_or(OK);
    }
    let deeper = st.deeper();

    if let Some(v) = wrapper(name, args, st, &deeper) {
        return v;
    }
    if name == "git" {
        return git(args, st);
    }
    if one_of("bash sh zsh dash cmd powershell pwsh", name) {
        return shell(name, args, seg, st);
    }
    if name == "source" || name == "." {
        return own(args.first(), args.get(1..).unwrap_or(&[]), st);
    }
    if one_of("curl wget invoke-webrequest iwr invoke-restmethod irm", name) {
        return fetcher(name, args, st);
    }
    if st.ctx.loose() && one_of("ping nslookup dig tracert traceroute test-netconnection tnc", name) {
        return OK;
    }
    if st.ctx.loose() && name == "gh" {
        return github(args);
    }
    if name == "ping" {
        return if args.iter().any(|a| !is_flag(a) && !crate::re!(r"^\d+$").is_match(&a.text) && !is_local_url(&a.text))
        {
            ask(format!("{NET} (ping)."))
        } else {
            OK
        };
    }
    if one_of("kill taskkill stop-process spps", name) {
        return killer(name, args, st);
    }
    if name == "docker" || name == "docker-compose" {
        if name == "docker-compose" {
            let mut all = vec![Word::plain("compose")];
            all.extend_from_slice(args);
            return docker(&all, st);
        }
        return docker(args, st);
    }
    // Looking up running programs (which one holds a port, what a process id is): reading only, on this computer.
    if one_of("get-ciminstance gcim get-wmiobject gwmi", name) {
        let lowered: Vec<String> = args.iter().map(|a| a.text.to_lowercase()).collect();
        if lowered.iter().any(|t| crate::re!(r"^-(computername|cn|cimsession|namespace|credential|query)$").is_match(t))
        {
            return ask("It asks another computer, or in a way that can't be checked (Get-CimInstance).");
        }
        let at = lowered.iter().position(|t| t == "-classname" || t == "-class").map_or(0, |n| n + 1);
        let cls = positionals(args, "-filter -property -classname -class").first().copied().or(args.get(at));
        return match cls {
            Some(c)
                if crate::re!(
                    r"(?i)^(win32_process|cim_process|win32_operatingsystem|win32_processor|win32_logicaldisk)$"
                )
                .is_match(&crate::code::policy::ci(&c.text)) =>
            {
                OK
            }
            _ => ask("It asks Windows about more than its running programs (Get-CimInstance)."),
        };
    }
    if name == "wmic"
        && lower(args.first()) == "process"
        && args.iter().any(|a| a.text.to_lowercase() == "get")
        && !args.iter().any(|a| {
            crate::re!(r"(?i)^(call|delete|create|set)$").is_match(&crate::code::policy::ci(&a.text))
                || crate::re!(r"(?i)^/(node|user|password)").is_match(&crate::code::policy::ci(&a.text))
        })
    {
        return OK;
    }
    if name == "sc" || (name == "sls" && st.shell != Shell::Ps) {
        return ask(format!("{} ({name}).", if name == "sc" { SYSTEM } else { DEPLOY }));
    }
    if let Some(why) = ASKED.get(name) {
        return ask(format!("{why} ({name})."));
    }
    if name == "set" || name == "export" || name == "setlocal" {
        if args.is_empty() {
            return ask("It would show every setting of this computer's environment, which can hold keys.");
        }
        if args.iter().any(|a| crate::re!(r"(?i)^(path|pathext|comspec)=").is_match(&crate::code::policy::ci(&a.text)))
        {
            return ask("It changes where programs are looked for (PATH).");
        }
        return OK;
    }
    if one_of("cd chdir pushd set-location sl push-location popd pop-location", name) {
        return OK; // (judged where the folder is kept track of)
    }
    if NOOP.contains(name) {
        return OK;
    }
    if TEXT.contains(name) {
        for a in args.iter().filter(|a| a.block) {
            if let Some(v) = block(a, st) {
                return v;
            }
        }
        return OK;
    }

    if let Some(v) = reader(name, args, st, &deeper) {
        return v;
    }

    if READ.contains(name) {
        let slash = (SLASH.contains(name) && st.shell != Shell::Bash) || name == "findstr" || name == "tasklist";
        return check_args(args, Mode::Read, st, &Opts { slash, ..Default::default() }).unwrap_or(OK);
    }
    if WRITE.contains(name) {
        let slash = SLASH.contains(name);
        if DELETES.contains(name) {
            let switch = |a: &Word| {
                slash && !a.quoted && crate::re!(r"^//?[a-zA-Z]{1,3}$").is_match(&a.text) && st.shell != Shell::Bash
            };
            if let Some(v) = check_deletes(args.iter().filter(|a| !switch(a)), st) {
                return v;
            }
        }
        // (Copying: from anywhere in the chat's folders, to the copy.)
        if COPIES.contains(name) && positionals(args, "").len() >= 2 {
            let skip = skip_values(args, "-value -filter -include -exclude");
            return check_args(args, Mode::Read, st, &Opts { slash, skip, last_writes: true }).unwrap_or(OK);
        }
        let skip = skip_values(args, "-value -filter -include -exclude -itemtype -type -encoding -name -newname");
        return check_args(args, Mode::Write, st, &Opts { slash, skip, ..Default::default() }).unwrap_or(OK);
    }
    if RUN.contains(name) {
        if DELETES.contains(name)
            && let Some(v) = check_deletes(args, st)
        {
            return v;
        }
        return runner(name, args, st);
    }
    // A program of the project itself, named by where it is (./build.sh, node_modules/.bin/x): its own tool.
    if dir {
        return own(Some(first), args, st);
    }
    // (Through npx: a package's program, fetched for the project.)
    if st.loose {
        return check_all(args, Mode::Write, st).unwrap_or(OK);
    }
    let known = crate::re!(r"^[\w.@+-]+$").is_match(name).then(|| name.to_string());
    ask_program(format!("\"{}\" isn't a program this mode knows, so it asks first.", short(name, 40)), known)
}
