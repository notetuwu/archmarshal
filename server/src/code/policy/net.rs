// What reaches the network: GitHub's own tool (attended), and curl, wget and Invoke-WebRequest, which may only reach
// this computer unasked (or, attended, read a page).
use super::args::{lower, positionals};
use super::paths::{Mode, check_path, is_local_url};
use super::types::{OK, St, Verdict, Word, ask, short};
use super::words::one_of;

/// (Attended.) GitHub's own tool: looking is fine, anything that changes what's there is asked.
pub(super) fn github(args: &[Word]) -> Verdict {
    let words = positionals(
        args,
        "-R --repo -L --limit --json -q --jq -t --template -s --state -B --base -H --head -b --branch -w --workflow -S --search --hostname",
    );
    let sub = lower(words.first().copied());
    let second = lower(words.get(1).copied());
    // (gh api: a look unless it's given something to send, or told another way than GET.)
    let sends = args.iter().enumerate().any(|(n, a)| {
        !a.quoted
            && (crate::re!(r"^(-f|-F|--field|--raw-field|--input)(=|$)").is_match(&a.text)
                || (crate::re!(r"^(-X|--method)(=|$)").is_match(&a.text) && {
                    let how = if a.text.contains('=') {
                        a.text.split('=').nth(1).unwrap_or("")
                    } else {
                        args.get(n + 1).map_or("", |w| w.text.as_str())
                    };
                    !how.eq_ignore_ascii_case("get")
                }))
    });
    let looks = sub.is_empty()
        || one_of("status search help version", &sub)
        || (one_of("pr issue run repo release workflow cache label gist project ruleset variable codespace org", &sub)
            && one_of("view list status diff checks watch ls", &second))
        || (sub == "auth" && second == "status")
        || (sub == "api" && !sends);
    if looks {
        OK
    } else {
        let more = if second.is_empty() { String::new() } else { format!(" {}", short(&second, 20)) };
        ask(format!("It changes something on GitHub, or signs in there (gh {sub}{more})."))
    }
}

/// curl, wget, Invoke-WebRequest: only to this computer.
pub(super) fn fetcher(name: &str, args: &[Word], st: &St) -> Verdict {
    // (Switches that take a value, so the value isn't read as the address; `files`: the value is a file.)
    let wget = name == "wget";
    let valued = if wget {
        "-O --output-document -o --output-file -P --directory-prefix -t --tries -T --timeout -U --user-agent --header --post-data --post-file --method --body-data -w --wait -a -Q -l"
    } else {
        "-X --request -H --header -d --data --data-raw --data-binary --data-urlencode --json -o --output -u --user -A --user-agent -e --referer -b --cookie -c --cookie-jar -F --form -m --max-time --connect-timeout -w --write-out --retry --retry-delay --retry-max-time -T --upload-file --limit-rate -z -y -Y -C --max-filesize --max-redirs -r --range -D --dump-header"
    };
    let files = if wget {
        "-O --output-document -o --output-file -P --directory-prefix --post-file -a"
    } else {
        "-o --output -T --upload-file -c --cookie-jar -D --dump-header"
    };
    let ps_valued = "-outfile -method -body -headers -contenttype -timeoutsec -useragent -infile -maximumredirection -credential -websession -sessionvariable";
    let mut urls: Vec<Word> = Vec::new();
    let mut i = 0;
    while i < args.len() {
        let a = &args[i];
        let t = a.text.as_str();
        let f = t.to_lowercase();
        if a.data || a.block {
            i += 1;
            continue;
        }
        if !a.quoted && t.starts_with('-') {
            if crate::re!(r"^(--proxy|--socks|--resolve|--connect-to|--unix-socket|--abstract-unix-socket|--interface|-K$|--config|--doh-url|--dns-servers|--preproxy|--netrc|--execute)").is_match(t)
                || f == "-proxy"
                || t == "-x"
                || (wget && t == "-e")
            {
                return ask("It sends the request by another way than straight to the address (a proxy or a settings file).");
            }
            if f == "--url" || f == "-uri" {
                if let Some(w) = args.get(i + 1) {
                    urls.push(w.clone());
                    i += 1;
                }
                i += 1;
                continue;
            }
            if f.starts_with("--url=") {
                urls.push(a.with_text(crate::base::js::from(t, 6)));
                i += 1;
                continue;
            }
            if one_of(valued, t) || one_of(ps_valued, &f) {
                i += 1;
                if let Some(v) = args.get(i) {
                    // (A file to send or to write to.)
                    if !v.data && !v.block && (one_of(files, t) || f == "-outfile" || f == "-infile") {
                        if let Some(bad) = check_path(&v.text, Mode::Write, st) {
                            return bad;
                        }
                    } else if crate::re!(r"^(-d|--data|--data-binary|--data-urlencode|-F|--form|--json)$").is_match(t)
                        && v.text.contains('@')
                        && let Some(file) = crate::re!(r#"@"?([^;"]+)"#).captures(&v.text)
                        && let Some(bad) = check_path(&file[1], Mode::Read, st)
                    {
                        return bad;
                    }
                }
                i += 1;
                continue;
            }
            if let Some(eq) = crate::re!(r"^--(output|output-document|directory-prefix)=(.+)$").captures(t)
                && let Some(bad) = check_path(&eq[2], Mode::Write, st)
            {
                return bad;
            }
            i += 1;
            continue;
        }
        urls.push(a.clone());
        i += 1;
    }
    let far = urls.iter().find(|u| !is_local_url(&u.text));
    // (Attended: reading a page is fine; sending something to another computer is asked.)
    if let Some(far) = far
        && st.ctx.loose()
    {
        let sends = args.iter().enumerate().any(|(n, a)| {
            if a.quoted || !a.text.starts_with('-') {
                return false;
            }
            let t = a.text.as_str();
            let f = t.to_lowercase();
            let next = args.get(n + 1).map_or("", |w| w.text.as_str());
            let value = if next.is_empty() { t.split('=').nth(1).unwrap_or("") } else { next }.to_lowercase();
            if crate::re!(r"^(-d|--data|--data-raw|--data-binary|--data-urlencode|--json|-F|--form|--form-string|-T|--upload-file|--post-data|--post-file|--body-data|--body-file)(=|$)").is_match(t)
                || crate::re!(r"^-d.").is_match(t)
            {
                return true;
            }
            if crate::re!(r"^(-X|--request|--method)(=|$)").is_match(t) || f == "-method" {
                return !one_of("get head options", &value);
            }
            f == "-body" || f == "-infile" || f == "-form"
        });
        return if sends {
            ask(format!("It sends something to another computer: {}", short(&far.text, 60)))
        } else {
            OK
        };
    }
    if let Some(far) = far {
        return ask(format!("It reaches the network beyond this computer: {}", short(&far.text, 60)));
    }
    if urls.is_empty() && !args.is_empty() {
        return ask(format!("It isn't clear which address {name} would reach."));
    }
    OK
}
