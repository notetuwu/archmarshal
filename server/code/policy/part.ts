// One part of a command (what stands between && ; |): commands inside it, variables, redirects, the shell's own
// words and loops. What it then runs is judged in command.ts.
import os from "node:os";
import { command } from "./command";
import { judgeText } from "./judge-text";
import { checkPath, isPrivate, SECRET_NAME, toPath } from "./paths";
import { ask, changes, OK, type Seg, short, type St, type Verdict, type Word } from "./types";
import { HARMLESS, KEYWORDS } from "./words";

/** One part of a command (what stands between && ; |). `cd`: the folder it goes to, when it is a change of folder. */
export function part(seg: Seg, st: St): { v: Verdict; cd?: string | null } {
  const stray = (w: Word) => w.vars.find((v) => !HARMLESS[st.shell].has(v) && !st.nums?.has(v));
  const loose = !!st.ctx.attended;
  /** The folders a variable names for certain: where it is, the person's own folder, the one for temporary files. */
  const known = (v: string): string | undefined =>
    /^pwd$/i.test(v)
      ? st.cwd
      : /^(env:)?(home|userprofile)$/i.test(v)
        ? st.ctx.home || os.homedir()
        : /^(env:)?(tmpdir|temp|tmp)$/i.test(v)
          ? st.ctx.temp || os.tmpdir()
          : undefined;
  const fill = (w: Word): Word => {
    if (!w.vars.some((v) => known(v))) return w;
    let text = w.text;
    for (const v of w.vars) {
      const to = known(v);
      if (to)
        text = text
          .split(st.shell === "cmd" ? `%${v}%` : `\${${v}}`)
          .join(to)
          .replace(new RegExp(`\\$${v.replace(/[^\w:]/g, "")}(?![\\w:])`, "g"), () => to);
    }
    return { ...w, text, vars: w.vars.filter((v) => /^pwd$/i.test(v) || !known(v)) };
  };
  // (Attended.) A command inside the command is judged as the command it is; and nothing may show a setting that by
  // its name holds a key, or name a place where keys are kept through a variable.
  if (loose)
    for (const w of [...seg.words, ...seg.redirects.map((r) => r.target)]) {
      for (const sub of w.subs || []) {
        const v = judgeText(sub, { ...st, depth: st.depth + 1 });
        if ("ask" in v) return { v };
      }
      const secret = w.vars.find((v) => SECRET_NAME.test(v) && !HARMLESS[st.shell].has(v));
      if (secret) return { v: ask(`It uses a setting of this computer that by its name holds a key ($${secret}).`) };
      if (w.vars.length && !w.block && isPrivate(w.text))
        return { v: ask(`It names a place where keys and sign-ins are kept: ${short(w.text)}`) };
    }
  for (let r of seg.redirects) {
    if (r.op === "<<<") continue;
    r = { ...r, target: fill(r.target) };
    // (Plan mode: output goes to the screen or nowhere, never into a file.)
    if (
      st.ctx.readOnly &&
      r.op !== "<" &&
      !r.target.vars.some((x) => x.toLowerCase() === "null") &&
      toPath(r.target.text, st)
    )
      return { v: changes(`it writes its output into a file (${short(r.target.text, 50)})`) };
    const v = stray(r.target);
    if (v && v.toLowerCase() !== "null")
      return { v: ask(`It writes to a place named by a variable ($${v}), which can't be checked.`) };
    if (r.target.vars.some((x) => x.toLowerCase() === "null")) continue;
    const bad = checkPath(r.target.text, r.op === "<" ? "read" : "write", st);
    if (bad) return { v: bad };
  }
  let words = seg.words.map(fill);
  while (words[0] && !words[0].quoted && !words[0].block && KEYWORDS.has(words[0].text)) words = words.slice(1);
  // (PowerShell's if (…) { … } else { … }: the blocks are commands.)
  if (st.shell === "ps")
    while (words[0] && !words[0].quoted && /^(if|elseif|else|try|catch|finally|while|do)$/i.test(words[0].text))
      words = words.slice(1);
  if (!words.length) return { v: OK };
  if (words.every((w) => w.block || (st.shell === "ps" && /^(else|elseif|catch|finally)$/i.test(w.text)))) {
    for (const w of words)
      if (w.block) {
        const v = judgeText(w.text, { ...st, shell: "ps", depth: st.depth + 1 });
        if ("ask" in v) return { v };
      }
    return { v: OK };
  }
  // A loop over numbers or plain words (for i in 1 2 3; do …; done): what it runs is judged as the parts that follow.
  // Its counter is harmless when it only ever holds a number.
  if (
    st.shell === "bash" &&
    !words[0].quoted &&
    words[0].text === "for" &&
    words[2]?.text === "in" &&
    /^[A-Za-z_]\w*$/.test(words[1]?.text || "") &&
    (loose || !words.slice(3).some((w) => stray(w)))
  ) {
    if (words.slice(3).every((w) => /^\d+$/.test(w.text) || /^\{\d+\.\.\d+\}$/.test(w.text)))
      st.nums?.add(words[1].text);
    return { v: OK };
  }
  if (st.shell === "ps" && !words[0].quoted) {
    // (for ($i = 0; $i -lt 30; $i++) { … }: the pieces in the brackets come as parts of their own.)
    if (/^(for|while)$/i.test(words[0].text) && words.length === 1) return { v: OK };
    const count = /^\$([A-Za-z_]\w*)(\+\+|--|=\d+)?$/.exec(words[0].text);
    if (
      count &&
      !HARMLESS.ps.has(count[1]) &&
      !/^env:/i.test(count[1]) &&
      (count[2]
        ? words.length === 1
        : (words[1]?.text === "=" && /^\d+$/.test(words[2]?.text || "") && words.length === 3) ||
          ((words[1]?.text === "+=" || words[1]?.text === "-=") && /^\d+$/.test(words[2]?.text || "")))
    ) {
      st.nums?.add(count[1]);
      return { v: OK };
    }
    if (/^\d+\.\.\d+$/.test(words[0].text) && words.length === 1) return { v: OK };
  }
  if (
    !words[0].quoted &&
    (st.shell === "ps"
      ? /^(for|foreach|switch|function|filter)$/i.test(words[0].text) && !words.slice(1).some((w) => w.block)
      : /^(for|case|function|select)$/.test(words[0].text))
  )
    return { v: ask("It has a loop or a function of its own, which can't be checked.") };
  return command(seg, words, st, stray);
}
