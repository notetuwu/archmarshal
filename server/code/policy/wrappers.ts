// What only passes its words on to another program (nohup, env, timeout, xargs, start, Start-Process): judged as
// the program it starts (program.ts), and asked when that would open a window or can't be told.
import { isFlag, positionals, programOf } from "./args";
import { judgeWords } from "./judge-text";
import { checkPath, isUrl } from "./paths";
import { program } from "./program";
import { ask, OK, type St, type Verdict, type Word } from "./types";
import { ADMIN, READ, set, TEXT, WINDOW } from "./words";

/** A program that starts another, judged as that one. Null: `name` isn't such a program. */
export function wrapper(name: string, args: Word[], st: St, deeper: St): Verdict | null {
  // What only passes its words on to another program.
  if (set("nohup command exec winpty nice stdbuf call builtin setsid").has(name)) {
    if (name === "command" && args[0]?.text === "-v") return OK;
    const at = args.findIndex((a) => !isFlag(a) && !/^\d+$/.test(a.text));
    return at >= 0 ? judgeWords(args.slice(at), deeper) : OK;
  }
  if (name === "env" || name === "cross-env" || name === "cross-env-shell" || name === "dotenv") {
    let i = 0;
    while (i < args.length && (isFlag(args[i]) || /^[A-Za-z_]\w*=/.test(args[i].text))) {
      if (/^(-u|--unset|-C|--chdir|-e|-f)$/.test(args[i].text)) i++;
      i++;
    }
    if (i >= args.length)
      return name === "env" && !args.length
        ? ask("It would show every setting of this computer's environment, which can hold keys.")
        : OK;
    return judgeWords(args.slice(i), deeper);
  }
  if (name === "timeout") {
    // (Windows: a pause. Elsewhere: a program with a limit on its time.)
    if (!args.length || /^\/\/?(t|nobreak)$/i.test(args[0].text) || (args.length === 1 && /^\d+$/.test(args[0].text)))
      return OK;
    let i = 0;
    while (i < args.length && isFlag(args[i])) {
      if (/^(-s|-k|--signal|--kill-after)$/.test(args[i].text)) i++;
      i++;
    }
    return args[i + 1] ? judgeWords(args.slice(i + 1), deeper) : OK;
  }
  if (name === "xargs") {
    let i = 0;
    while (i < args.length && isFlag(args[i])) {
      if (/^-[IiEnPLsd]$/.test(args[i].text)) i++;
      i++;
    }
    const inner = args[i] ? programOf(args[i]).name : "echo";
    return READ.has(inner) || TEXT.has(inner) || inner === "grep" || inner === "rg"
      ? judgeWords(args.slice(i), deeper)
      : ask(`It runs "${inner}" on names that aren't written in the command, so they can't be checked.`);
  }
  if (name === "start" || name === "start-process" || name === "saps") {
    if (name === "start" && st.shell !== "ps") {
      // (cmd's start: a title in quotes first, then its switches.)
      let i = 0,
        hiddenWindow = false;
      if (args[0]?.quoted && args[0].raw.startsWith('"')) i++;
      for (; i < args.length && /^\/\/?[a-zA-Z]+$/.test(args[i].text) && !args[i].quoted; i++) {
        const f = args[i].text.toLowerCase().replace(/^\/\//, "/");
        if (f === "/b") hiddenWindow = true;
        if (f === "/d") i++;
      }
      if (!hiddenWindow || !args[i] || isUrl(args[i].text))
        return ask(`${WINDOW} (start). To start something in the background, run it as a background command instead.`);
      return judgeWords(args.slice(i), deeper);
    }
    const lowered = args.map((a) => a.text.toLowerCase());
    if (lowered.some((t) => t === "-verb")) return ask(`${ADMIN} (Start-Process -Verb).`);
    const quiet = lowered.some(
      (t, n) => t === "-nonewwindow" || (/^-w(indowstyle)?$/.test(t) && lowered[n + 1] === "hidden"),
    );
    if (!quiet) return ask(`${WINDOW} (Start-Process without -WindowStyle Hidden or -NoNewWindow).`);
    const fileAt = lowered.findIndex((t) => t === "-filepath"),
      valued = set(
        "-windowstyle -w -workingdirectory -redirectstandardoutput -redirectstandarderror -redirectstandardinput -argumentlist -args -filepath -credential",
      );
    const file = fileAt >= 0 ? args[fileAt + 1] : positionals(args, valued)[0];
    if (!file) return ask("It isn't clear which program it would start.");
    const argAt = lowered.findIndex((t) => t === "-argumentlist" || t === "-args");
    const given: Word[] = [];
    if (argAt >= 0)
      for (
        let i = argAt + 1;
        i < args.length &&
        !(
          isFlag(args[i]) &&
          /^-(windowstyle|w|nonewwindow|workingdirectory|redirect.*|passthru|wait|filepath)$/i.test(args[i].text)
        );
        i++
      )
        given.push(
          ...(args[i].quoted && /\s/.test(args[i].text)
            ? args[i].text
                .split(/\s+/)
                .filter(Boolean)
                .map((t) => ({ ...args[i], text: t }))
            : [args[i]]),
        );
    for (const flag of ["-workingdirectory", "-redirectstandardoutput", "-redirectstandarderror"]) {
      const at = lowered.indexOf(flag);
      if (at >= 0 && args[at + 1]) {
        const bad = checkPath(args[at + 1].text, "write", st);
        if (bad) return bad;
      }
    }
    return program(file, given, deeper, null);
  }
  return null;
}
