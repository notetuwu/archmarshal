// Plan mode: only what reads runs. Why a program isn't only a look (notALook); git's looks are in git.ts.
// Paths are checked as in "Edit automatically", where reading goes anywhere but what's guarded.
import { lower, positionals } from "./args";
import { gitLooks } from "./git";
import { changes, short, type St, unsure, type Verdict, type Word } from "./types";
import { ASKED, ASKS_ONLY, DELETES, LOOKS, NET, NOOP, READ, RUN, set, TEXT, WINDOW, WRITE } from "./words";

// ---- Plan mode: only what reads ---------------------------------------------------------------------------------------
// A plan is made by looking: listing, reading and searching files, and git's own looks. What would change something
// (files, the repository, the computer), run the project's tools, start or end programs, or reach the network, waits
// for the plan's approval; and so does what can't be read with certainty. Paths are checked as in "Edit
// automatically": reading goes anywhere but the files kept from the model and where keys are kept.

/** Plan mode: why a program isn't a look (null: it only reads, and goes on to have its paths checked). */
export function notALook(name: string, dir: boolean, args: Word[], st: St): Verdict | null {
  const has = (re: RegExp) => args.some((a) => !a.quoted && re.test(a.text));
  if (dir) return unsure(`it runs a program or script by its path (${short(name, 40)}), which can do anything`);
  if (
    set(
      "nohup command exec winpty nice stdbuf call builtin setsid env cross-env cross-env-shell dotenv timeout xargs",
    ).has(name)
  )
    return null; // (judged as what they pass on)
  if (set("bash sh zsh dash cmd powershell pwsh").has(name)) return null; // (judged as the commands they're given; a script is refused in own())
  if (name === "git") return gitLooks(args);
  if (NOOP.has(name) || TEXT.has(name) || LOOKS.has(name)) return null;
  if (name === "find" && st.shell !== "cmd")
    return has(/^-(delete|fprint0?|fprintf|fls)$/) ? changes("find -delete or -fprint changes files") : null; // (-exec: judged as what it runs)
  if (set("grep egrep fgrep rg ag ack findstr select-string").has(name) || (name === "sls" && st.shell === "ps"))
    return null;
  if (name === "sed")
    return args.some(
      (a) => !a.quoted && /^(-[a-zA-Z]*i|--in-place)/.test(a.text) && !/^-(e|n|E|r|s|z|u)+$/.test(a.text),
    )
      ? changes("sed -i changes the file in place")
      : null;
  if (name === "awk" || name === "gawk") return has(/^-i$|^--include$/) ? unsure("awk -i loads a program") : null;
  if (name === "sort" || name === "uniq")
    return has(/^(-o|--output)(=|$)/) ? changes(`${name} -o writes a file`) : null;
  if (name === "tee" || name === "tee-object") return changes(`${name} writes a file`);
  if (name === "wmic")
    return lower(args[0]) === "process" && has(/^get$/i) && !has(/^(call|delete|create|set)$/i)
      ? null
      : unsure("wmic can change the computer");
  if (READ.has(name)) return null;
  // The project's tools: only their version, help, or what's installed.
  if (RUN.has(name)) {
    const words = positionals(args);
    if (args.length === 1 && ASKS_ONLY.test(args[0].text)) return null;
    if (
      set("npm pnpm yarn bun").has(name) &&
      set("ls list ll la why explain -v --version").has(lower(words[0])) &&
      !has(/^(-g|--global)$/)
    )
      return null;
    if ((name === "pip" || name === "pip3") && set("list show freeze").has(lower(words[0]))) return null;
    if (name === "cargo" && set("tree metadata --version").has(lower(words[0]))) return null;
    return changes(
      `${name} runs the project's tools (a build, a test, an install or a script), which can change things`,
    );
  }
  if (WRITE.has(name)) return changes(`${name} ${DELETES.has(name) ? "deletes" : "changes or makes"} files`);
  if (set("curl wget invoke-webrequest iwr invoke-restmethod irm ping").has(name) || ASKED.get(name) === NET)
    return changes(`${name} reaches the network`);
  if (set("start start-process saps").has(name) || ASKED.get(name) === WINDOW)
    return changes(`${name} starts a program or opens a window`);
  if (set("kill taskkill stop-process spps pkill killall").has(name)) return changes(`${name} ends programs`);
  if (name === "docker" || name === "docker-compose") return changes("docker starts, changes or reaches containers");
  if (name === "set" || name === "export" || name === "setlocal")
    return args.length ? null : unsure("it shows every setting of the environment, which can hold keys");
  const why = ASKED.get(name);
  if (why) return changes(`${name}: ${why.charAt(0).toLowerCase()}${why.slice(1)}`);
  return unsure(`"${short(name, 40)}" isn't a program known to only read`);
}
