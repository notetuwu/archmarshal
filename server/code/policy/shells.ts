// Shells inside the command (bash -c, cmd /c, powershell -Command), read as the commands they're given; the
// project's own scripts; and ending programs, by number (fine) or by name (asked).
import { block, checkArgs } from "./args";
import { judgeText } from "./judge-text";
import { checkPath } from "./paths";
import { ask, OK, type Seg, short, type St, unsure, type Verdict, type Word } from "./types";
import { BYNAME } from "./words";

/** bash, sh, cmd, powershell: what they're given to run is read as the command it is. */
export function shell(name: string, args: Word[], seg: Seg | null, st: St): Verdict {
  const deeper = { ...st, depth: st.depth + 1 };
  if (name === "cmd") {
    const at = args.findIndex((a) => /^\/\/?[ck]$/i.test(a.text));
    if (at < 0)
      return args.length
        ? ask("It starts another shell in a way that can't be checked.")
        : ask("It starts a shell that waits for typing.");
    const rest = args.slice(at + 1);
    return rest.length
      ? judgeText(rest.length === 1 ? rest[0].text : rest.map((r) => r.raw).join(" "), { ...deeper, shell: "cmd" })
      : OK;
  }
  if (name === "powershell" || name === "pwsh") {
    for (let i = 0; i < args.length; i++) {
      const t = args[i].text.toLowerCase();
      if (args[i].block) return block(args[i], deeper) || OK;
      if (!t.startsWith("-") || args[i].quoted)
        return judgeText(
          args.slice(i).length === 1
            ? args[i].text
            : args
                .slice(i)
                .map((r) => r.raw)
                .join(" "),
          { ...deeper, shell: "ps" },
        );
      if (/^-(e|ec|en|enc|enco|encod|encode|encoded|encodedc.*)$/.test(t))
        return ask("It runs a command that's written in code (-EncodedCommand), which can't be read.");
      if (/^-(c|co|com|comm|comma|comman|command)$/.test(t)) {
        const rest = args.slice(i + 1);
        return !rest.length
          ? OK
          : rest[0].block
            ? block(rest[0], deeper) || OK
            : judgeText(rest.length === 1 ? rest[0].text : rest.map((r) => r.raw).join(" "), {
                ...deeper,
                shell: "ps",
              });
      }
      if (/^-(f|fi|fil|file)$/.test(t)) return own(args[i + 1], args.slice(i + 2), st);
      if (
        /^-(ex|exe|exec|execu.*|ep|w|wi|win.*|windowstyle|inputformat|outputformat|configurationname|version|psconsolefile|workingdirectory|wd)$/.test(
          t,
        )
      )
        i++;
    }
    return ask("It starts a shell that waits for typing.");
  }
  // bash, sh, zsh, dash
  for (let i = 0; i < args.length; i++) {
    const t = args[i].text;
    if (!args[i].quoted && /^-[a-zA-Z]*c[a-zA-Z]*$/.test(t))
      return args[i + 1] ? judgeText(args[i + 1].text, { ...deeper, shell: "bash" }) : OK;
    if (!args[i].quoted && t.startsWith("-")) {
      if (t === "-o" || t === "-O" || t === "--rcfile" || t === "--init-file") i++;
      continue;
    }
    return own(args[i], args.slice(i + 1), st);
  }
  if (seg?.heredoc) return judgeText(seg.heredoc.body, { ...deeper, shell: "bash" });
  return ask(
    seg?.before === "|"
      ? "It runs whatever is piped into a shell, which can't be checked."
      : "It starts a shell that waits for typing.",
  );
}

/** A script or program of the project itself, named by its path: its own tool, as npm test is. */
export function own(file: Word | undefined, args: Word[], st: St): Verdict {
  if (st.ctx.readOnly)
    return unsure(`it runs a script or program (${short(file?.text || "?", 50)}), which can do anything`);
  if (!file) return OK;
  const bad = checkPath(file.text, "write", st);
  if (bad)
    return "ask" in bad && /outside/.test(bad.ask)
      ? ask(`It runs a program from outside its own copy: ${short(file.text)}`)
      : bad;
  return checkArgs(args, "write", st) || OK;
}

/** Ending programs: by their number is fine (it knows the numbers of what it started); by name asks. */
export function killer(name: string, args: Word[], st: St): Verdict {
  // (Attended: "kill $(lsof -t -i:3000)", "kill $PID": the number is only known when it runs.)
  if (st.ctx.attended) args = args.map((a) => (a.vars.length ? { ...a, text: "99999" } : a));
  const texts = args.map((a) => a.text.toLowerCase().replace(/^\/\//, "/"));
  if (name === "taskkill") {
    if (texts.some((t) => t === "/im" || t === "/fi" || t === "/s"))
      return ask(`${BYNAME} (this app is one of them, if it's node).`);
    return OK;
  }
  if (texts.some((t) => /^-(na|nam|name|processname|inputobject)$/.test(t))) return ask(`${BYNAME}.`);
  // ("kill -9 123": the first word may name the signal; "-s KILL" too.)
  let i = 0;
  if (
    name === "kill" &&
    /^-(\d+|[a-z]+)$/.test(texts[0] || "") &&
    !/^-(id|force|confirm|whatif|passthru)$/.test(texts[0])
  )
    i = texts[0] === "-s" || texts[0] === "-n" ? 2 : 1;
  for (; i < texts.length; i++) {
    const t = texts[i];
    if (
      /^-(id|force|passthru|whatif|erroraction|ea)$/.test(t) ||
      /^-confirm/.test(t) ||
      t === "--" ||
      /^(silentlycontinue|stop|continue|ignore)$/.test(t)
    )
      continue;
    if (/^%\d+$/.test(t) || t === "$!") continue;
    if (/^\d+$/.test(t)) {
      if (t === "0" || t === "1") return ask("It would end programs it didn't start (the system's own).");
      continue;
    }
    if (/^-\d+$/.test(t)) return ask("It would end a whole group of programs, or every one.");
    return ask(`${BYNAME}.`);
  }
  // (Given nothing by number, it ends whatever is piped into it: Get-Process node | Stop-Process.)
  if ((name === "stop-process" || name === "spps") && !texts.some((t) => /^\d+$/.test(t))) return ask(`${BYNAME}.`);
  return OK;
}
