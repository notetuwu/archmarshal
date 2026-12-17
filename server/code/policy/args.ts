// What a program is given: its switches, its other words, and every path among them (checked in paths.ts);
// what deleting may reach; a program's name as it's looked up.
import path from "node:path";
import { judgeText } from "./judge-text";
import { checkPath, inside, toPath } from "./paths";
import { ask, short, type St, type Verdict, type Word } from "./types";

export const lower = (w: Word | undefined) => (w ? w.text.toLowerCase() : "");
export const isFlag = (w: Word) => !w.quoted && /^-/.test(w.text);
/** The words that aren't switches; after `valued` switches the next word is left out too. */
export function positionals(args: Word[], valued?: Set<string>): Word[] {
  const out: Word[] = [];
  for (let i = 0; i < args.length; i++) {
    if (isFlag(args[i])) {
      if (valued?.has(args[i].text.toLowerCase()) && !args[i].text.includes("=")) i++;
      continue;
    }
    out.push(args[i]);
  }
  return out;
}

/** Every path among a program's words. `skip`: words that are text (their places in `args`). */
export function checkArgs(
  args: Word[],
  mode: "read" | "write",
  st: St,
  o: { slash?: boolean; skip?: Set<number>; last?: "write" } = {},
): Verdict | null {
  const lastAt = o.last ? args.findLastIndex((a) => !isFlag(a) && !a.block && !a.data) : -1;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (o.skip?.has(i) || a.data) continue;
    if (a.block) {
      const v = block(a, st);
      if (v) return v;
      continue;
    }
    let t = a.text;
    if (!t) continue;
    // (Git Bash turns "/x" into a path, so there such a switch is written "//x".)
    if (o.slash && !a.quoted && /^\/\/?[A-Za-z?]{1,14}(:.*)?$/.test(t)) continue;
    if (/^env:/i.test(t)) return ask("It would show this computer's environment, which can hold keys.");
    if (!a.quoted && t.startsWith("-")) {
      const eq = /^--?[\w-]+[=:](.+)$/.exec(t),
        glued = /^-[A-Za-z]((?:[.~\\/]|[A-Za-z]:[\\/]).*)$/.exec(t);
      if (eq) t = eq[1];
      else if (glued) t = glued[1];
      else continue;
    }
    const v = checkPath(t, i === lastAt ? "write" : mode, st);
    if (v) return v;
  }
  return null;
}

/** A PowerShell block given to a program ({ $_.Length -gt 100 }): a plain test or pick of what's piped through is
 *  fine; anything more is read as the commands it is. */
export function block(w: Word, st: St): Verdict | null {
  const t = w.text;
  const plain = (t.match(/'[^']*'|"[^"$`]*"|\S+/g) || []).every(
    (p) =>
      /^\$_(\.\w+)*$/.test(p) ||
      /^-(i|c)?(eq|ne|gt|lt|ge|le|like|notlike|match|notmatch|and|or|not|contains|notcontains|in|notin|is|isnot)$/i.test(
        p,
      ) ||
      /^'[^']*'$/.test(p) ||
      /^"[^"$`]*"$/.test(p) ||
      /^\d+(\.\d+)?(kb|mb|gb)?$/i.test(p) ||
      /^\$(true|false|null)$/i.test(p),
  );
  if (plain) return null;
  const v = judgeText(t, { ...st, shell: "ps", depth: st.depth + 1 });
  return "ask" in v ? v : null;
}

/** Deleting: not the copy as a whole, nor everything at its top. */
export function checkDeletes(args: Word[], st: St): Verdict | null {
  for (const a of args) {
    if (isFlag(a) || a.block) continue;
    const full = toPath(a.text, st);
    if (!full) continue;
    const top = path.resolve(st.ctx.cwd);
    const where = st.ctx.attended ? "the project's folder" : "its copy of the project";
    if (path.relative(top, full) === "")
      return ask(
        st.ctx.attended
          ? "It would delete the whole folder of the project."
          : "It would delete its whole copy of the project.",
      );
    if (path.relative(top, path.dirname(full)) === "" && /^[.*?]*[*?][.*?]*$/.test(path.basename(full)))
      return ask(`It would delete everything at the top of ${where}.`);
    if (path.relative(top, full).toLowerCase() === ".git")
      return ask(
        st.ctx.attended
          ? "It would delete the project's history (.git)."
          : "It would delete the copy's own history (.git).",
      );
    // (Attended: the folder is the person's own, and a folder above one of the chat's folders takes that one with it.)
    if (
      st.ctx.attended &&
      st.ctx.roots.some((r) => path.relative(full, path.resolve(r)) !== "" && inside(full, path.resolve(r)))
    )
      return ask(`It would delete a folder that holds the project: ${short(full)}`);
  }
  return null;
}

/** A program's name as it's looked up: without its folder and .exe, in small letters. `dir`: it was named with a path. */
export function programOf(w: Word): { name: string; dir: boolean } {
  const t = w.text.replace(/^["']|["']$/g, ""),
    dir = /[\\/]/.test(t);
  return { name: (dir ? t.split(/[\\/]/).pop() || "" : t).toLowerCase().replace(/\.(exe|cmd|bat|com)$/, ""), dir };
}
/** The places in `args` right after one of these switches (their values are text, not paths). */
export function skipValues(args: Word[], flags: Set<string>): Set<number> {
  const skip = new Set<number>();
  args.forEach((a, n) => {
    if (!a.quoted && flags.has(a.text.toLowerCase())) skip.add(n + 1);
  });
  return skip;
}
