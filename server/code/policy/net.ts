// What reaches the network: GitHub's own tool (attended), and curl, wget and Invoke-WebRequest, which may only reach
// this computer unasked (or, attended, read a page).
import { lower, positionals } from "./args";
import { checkPath, isLocalUrl } from "./paths";
import { ask, OK, short, type St, type Verdict, type Word } from "./types";
import { set } from "./words";

/** (Attended.) GitHub's own tool: looking is fine, anything that changes what's there is asked. */
export function github(args: Word[]): Verdict {
  const words = positionals(
      args,
      set(
        "-R --repo -L --limit --json -q --jq -t --template -s --state -B --base -H --head -b --branch -w --workflow -S --search --hostname",
      ),
    ),
    sub = lower(words[0]),
    second = lower(words[1]);
  // (gh api: a look unless it's given something to send, or told another way than GET.)
  const sends = args.some(
    (a, n) =>
      !a.quoted &&
      (/^(-f|-F|--field|--raw-field|--input)(=|$)/.test(a.text) ||
        (/^(-X|--method)(=|$)/.test(a.text) &&
          !/^get$/i.test(a.text.includes("=") ? a.text.split("=")[1] : args[n + 1]?.text || ""))),
  );
  const looks =
    !sub ||
    sub === "status" ||
    sub === "search" ||
    sub === "help" ||
    sub === "version" ||
    (set("pr issue run repo release workflow cache label gist project ruleset variable codespace org").has(sub) &&
      set("view list status diff checks watch ls").has(second)) ||
    (sub === "auth" && second === "status") ||
    (sub === "api" && !sends);
  return looks
    ? OK
    : ask(`It changes something on GitHub, or signs in there (gh ${sub}${second ? ` ${short(second, 20)}` : ""}).`);
}

/** curl, wget, Invoke-WebRequest: only to this computer. */
export function fetcher(name: string, args: Word[], st: St): Verdict {
  // (Switches that take a value, so the value isn't read as the address; `files`: the value is a file.)
  const wget = name === "wget";
  const valued = wget
    ? set(
        "-O --output-document -o --output-file -P --directory-prefix -t --tries -T --timeout -U --user-agent --header --post-data --post-file --method --body-data -w --wait -a -Q -l",
      )
    : set(
        "-X --request -H --header -d --data --data-raw --data-binary --data-urlencode --json -o --output -u --user -A --user-agent -e --referer -b --cookie -c --cookie-jar -F --form -m --max-time --connect-timeout -w --write-out --retry --retry-delay --retry-max-time -T --upload-file --limit-rate -z -y -Y -C --max-filesize --max-redirs -r --range -D --dump-header",
      );
  const files = wget
    ? set("-O --output-document -o --output-file -P --directory-prefix --post-file -a")
    : set("-o --output -T --upload-file -c --cookie-jar -D --dump-header");
  const psValued = set(
    "-outfile -method -body -headers -contenttype -timeoutsec -useragent -infile -maximumredirection -credential -websession -sessionvariable",
  );
  const urls: Word[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i],
      t = a.text,
      f = t.toLowerCase();
    if (a.data || a.block) continue;
    if (!a.quoted && t.startsWith("-")) {
      if (
        /^(--proxy|--socks|--resolve|--connect-to|--unix-socket|--abstract-unix-socket|--interface|-K$|--config|--doh-url|--dns-servers|--preproxy|--netrc|--execute)/.test(
          t,
        ) ||
        f === "-proxy" ||
        t === "-x" ||
        (wget && t === "-e")
      )
        return ask("It sends the request by another way than straight to the address (a proxy or a settings file).");
      if (/^(--url|-uri)$/.test(f)) {
        if (args[i + 1]) urls.push(args[++i]);
        continue;
      }
      if (/^--url=/.test(f)) {
        urls.push({ ...a, text: t.slice(6) });
        continue;
      }
      if (valued.has(t) || psValued.has(f)) {
        const v = args[++i];
        // (A file to send or to write to.)
        if (v && !v.data && !v.block && (files.has(t) || f === "-outfile" || f === "-infile")) {
          const bad = checkPath(v.text, "write", st);
          if (bad) return bad;
        } else if (v && /^(-d|--data|--data-binary|--data-urlencode|-F|--form|--json)$/.test(t) && /@/.test(v.text)) {
          const file = /@"?([^;"]+)/.exec(v.text)?.[1];
          const bad = file ? checkPath(file, "read", st) : null;
          if (bad) return bad;
        }
        continue;
      }
      const eq = /^--(output|output-document|directory-prefix)=(.+)$/.exec(t);
      if (eq) {
        const bad = checkPath(eq[2], "write", st);
        if (bad) return bad;
      }
      continue;
    }
    urls.push(a);
  }
  const far = urls.find((u) => !isLocalUrl(u.text));
  // (Attended: reading a page is fine; sending something to another computer is asked.)
  if (far && st.ctx.attended) {
    const sends = args.some((a, n) => {
      if (a.quoted || !a.text.startsWith("-")) return false;
      const t = a.text,
        f = t.toLowerCase(),
        value = (args[n + 1]?.text || t.split("=")[1] || "").toLowerCase();
      if (
        /^(-d|--data|--data-raw|--data-binary|--data-urlencode|--json|-F|--form|--form-string|-T|--upload-file|--post-data|--post-file|--body-data|--body-file)(=|$)/.test(
          t,
        ) ||
        /^-d./.test(t)
      )
        return true;
      if (/^(-X|--request|--method)(=|$)/.test(t) || f === "-method") return !/^(get|head|options)$/.test(value);
      return f === "-body" || f === "-infile" || f === "-form";
    });
    return sends ? ask(`It sends something to another computer: ${short(far.text, 60)}`) : OK;
  }
  if (far) return ask(`It reaches the network beyond this computer: ${short(far.text, 60)}`);
  if (!urls.length && args.length) return ask(`It isn't clear which address ${name} would reach.`);
  return OK;
}
