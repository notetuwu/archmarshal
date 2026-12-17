// The rest of a part of a command (part.ts): settings for what follows, values only known when it runs, a change
// of folder; then the program it runs (program.ts).
import { isFlag, programOf } from "./args";
import { judgeText } from "./judge-text";
import { part } from "./part";
import { checkPath, toPath } from "./paths";
import { program } from "./program";
import { ask, OK, type Seg, short, type St, type Verdict, type Word } from "./types";
import { FILERS, NOOP, PASSES, READ, RUN, SEARCHES, set, TEXT } from "./words";

/** (Attended.) Whether a program may be given a value that's only known when it runs ($NAME, $(…)): what only reads,
 *  writes text, or is the project's own tool. What passes its words on to another program is judged as that one. */
function takesUnknown(name: string, args: Word[]): boolean {
  if (READ.has(name) || TEXT.has(name) || NOOP.has(name) || SEARCHES.has(name) || PASSES.has(name))
    return !(name === "find" && args.some((a) => /^-(delete|exec|execdir|ok|okdir)$/.test(a.text)));
  if (name === "sed")
    return !args.some(
      (a) => !a.quoted && /^(-[a-zA-Z]*i|--in-place)/.test(a.text) && !/^-(e|n|E|r|s|z|u)+$/.test(a.text),
    );
  if (
    name === "export" ||
    name === "set" ||
    name === "readonly" ||
    name === "git" ||
    name === "gh" ||
    name === "kill" ||
    name === "mkdir" ||
    name === "touch" ||
    name === "new-item" ||
    name === "ni" ||
    name === "md"
  )
    return true;
  if (set("curl wget invoke-webrequest iwr invoke-restmethod irm ping docker docker-compose").has(name)) return true;
  return RUN.has(name) && !FILERS.has(name);
}

/** A part's words once its redirects and the shell's own words are read (part.ts). `stray`: a variable of a word whose
 *  value isn't known here. */
export function command(
  seg: Seg,
  words: Word[],
  st: St,
  stray: (w: Word) => string | undefined,
): { v: Verdict; cd?: string | null } {
  const loose = !!st.ctx.attended;
  // A setting for what follows (NAME=value command; $env:NAME = "value").
  if (
    st.shell === "ps" &&
    /^\$(env:\w+|ErrorActionPreference|ProgressPreference)(=.*)?$/i.test(words[0].text) &&
    (words[0].text.includes("=") || words[1]?.text.startsWith("="))
  ) {
    if (/^\$env:(path|pathext|comspec)\b/i.test(words[0].text))
      return { v: ask("It changes where programs are looked for (PATH).") };
    const value = loose ? undefined : words.slice(1).find((w) => stray(w));
    return { v: value ? ask(`It uses a variable ($${stray(value)}) whose value can't be checked here.`) : OK };
  }
  while (words[0] && st.shell === "bash" && /^[A-Za-z_]\w*=/.test(words[0].raw)) {
    if (
      /^(PATH|LD_PRELOAD|LD_LIBRARY_PATH|GIT_SSH|GIT_SSH_COMMAND|GIT_EXEC_PATH|BASH_ENV|ENV|PROMPT_COMMAND|NODE_OPTIONS|PYTHONSTARTUP)=/.test(
        words[0].raw,
      )
    )
      return { v: ask(`It changes how programs are found or started (${words[0].raw.split("=")[0]}).`) };
    const v = loose ? undefined : stray(words[0]);
    if (v) return { v: ask(`It uses a variable ($${v}) whose value can't be checked here.`) };
    words = words.slice(1);
  }
  if (!words.length) return { v: OK };
  const shown = (v: string) => (v === "(…)" ? "$(…)" : st.shell === "cmd" ? `%${v}%` : `$${v}`);
  if (loose) {
    // A value only known when it runs: fine for what reads or is the project's own tool; not for what changes files,
    // and never as the program itself.
    const head = words[0],
      named = head.block ? undefined : stray(head);
    if (named && st.shell === "ps" && !head.quoted && /^\$[A-Za-z_][\w:]*$/.test(head.text)) {
      // (PowerShell: $x = …; $x alone; $x -eq 1; $x.Count.)
      if (/^[+-]?=$/.test(words[1]?.text || ""))
        return words[2] && !words[2].quoted && !/^(\d+|\$[\w:?]+|@)$/.test(words[2].text)
          ? part({ ...seg, words: words.slice(2), redirects: [] }, st)
          : { v: OK };
      if (words.length === 1 || /^-[a-z]+$/i.test(words[1].text) || /^\.\w+$/.test(words[1].text)) return { v: OK };
    }
    if (named)
      return { v: ask(`It runs a program named by a value that's only known when it runs (${shown(named)}).`) };
    const odd = words.slice(1).find((w) => !w.block && stray(w));
    if (odd && set("cd chdir pushd set-location sl push-location").has(programOf(head).name))
      return {
        v: ask(
          `It goes to a folder that's only known when it runs (${shown(stray(odd)!)}), so what follows can't be placed.`,
        ),
      };
    if (odd && !takesUnknown(programOf(head).name, words.slice(1)))
      return {
        v: ask(
          `It changes files or programs by a value that's only known when it runs (${shown(stray(odd)!)}), so where it lands can't be checked.`,
        ),
      };
  } else
    for (const w of words) {
      const v = w.block ? undefined : stray(w);
      if (v) return { v: ask(`It uses a variable (${shown(v)}) whose value can't be checked here.`) };
    }
  const first = words[0],
    args = words.slice(1);
  if (first.block) {
    const v = judgeText(first.text, { ...st, shell: "ps", depth: st.depth + 1 });
    return { v };
  }
  if (st.shell === "ps" && !first.quoted) {
    // (What's left of an expression in brackets: (Get-Content x) -replace "a", "b"; (…).Count.)
    if (
      /^-(i|c)?(replace|join|split|match|notmatch|like|notlike|eq|ne|gt|lt|ge|le|f|and|or|not|contains|in|is|as)$/i.test(
        first.text,
      ) ||
      /^\.\w+$/.test(first.text)
    )
      return { v: OK };
    if (/^\[.+/.test(first.text) || /^@$/.test(first.text) || first.data)
      return { v: ask("It calls into Windows directly ([…]::…), which can't be checked.") };
    // (A test of its own: $LASTEXITCODE -ne 0.)
    if (/^(\d+|\$[\w?]+)$/.test(first.text)) return { v: OK };
  }
  const { name } = programOf(first);
  if (set("cd chdir pushd set-location sl push-location").has(name)) {
    const to = args.filter((a) => !(isFlag(a) || (/^\/d$/i.test(a.text) && !a.quoted)))[0];
    if (!to || to.text === "-")
      return { v: ask("It goes to a folder that isn't named, so what follows can't be placed.") };
    const bad = checkPath(to.text, "read", st);
    if (bad)
      return {
        v:
          "ask" in bad && /outside/.test(bad.ask)
            ? ask(`It goes to a folder outside this chat's folders: ${short(toPath(to.text, st) || to.text)}`)
            : bad,
      };
    return { v: OK, cd: toPath(to.text, st) };
  }
  if (name === "popd" || name === "pop-location") return { v: OK, cd: null };
  return { v: program(first, args, st, seg) };
}
