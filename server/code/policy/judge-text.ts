// A whole command line, read part by part (part.ts) with the folder it is in kept track of, and words that came
// out of a wrapper judged as the program they are.
import { parse } from "./parse";
import { part } from "./part";
import { ask, OK, type St, type Verdict, type Word } from "./types";

/** Words that came out of a wrapper (env X=1 npm test; find -exec …): the program they are. */
export function judgeWords(words: Word[], st: St): Verdict {
  if (!words.length) return OK;
  if (st.depth > 6) return ask("It wraps commands in commands too deeply to check.");
  return part({ words, redirects: [], before: "" }, st).v;
}

/** A whole command line, in one shell's way of writing. Keeps track of the folder it is in (cd), so what comes after
 *  a change of folder is placed where it would really run; where that isn't certain (cd x; … runs on even when the
 *  cd failed), every folder it could be in has to pass. */
export function judgeText(src: string, st: St): Verdict {
  if (st.depth > 6) return ask("It wraps commands in commands too deeply to check.");
  if (src.length > 30_000) return ask("It is too long to check.");
  // (How the harness itself has a model write a commit's message: "$(cat <<'EOF' … EOF)". The text is taken as it
  // is, nothing in it is run.)
  if (st.shell === "bash")
    src = src.replace(
      /\$\(\s*cat\s*<<-?\s*(['"])([A-Za-z_]\w*)\1[ \t]*\r?\n[\s\S]*?\r?\n[ \t]*\2[ \t]*\r?\n?[ \t]*\)/g,
      "TEXT",
    );
  // (Counting: "for i in $(seq 1 30)". Only numbers come out of it.)
  if (st.shell === "bash") src = src.replace(/\$\(\s*seq(\s+\d+){1,3}\s*\)/g, "1");
  const segs = parse(src, st.shell, !!st.ctx.attended);
  if (typeof segs === "string") return ask(segs);
  st = { ...st, nums: st.nums || new Set() };
  let cwds = [st.cwd];
  const seen = new Set(cwds);
  for (let n = 0; n < segs.length; n++) {
    const seg = segs[n];
    if (seg.heredoc && !seg.heredoc.quoted && /\$\(|`/.test(seg.heredoc.body))
      return ask("It runs a command inside a text block ($(…) or backticks), which can't be checked.");
    if (seg.before === "(" || seg.before === ")" || seg.before === "||" || seg.before === "&") cwds = [...seen];
    const to: string[] = [];
    let moved = false,
      back = false;
    for (const cwd of cwds) {
      const r = part(seg, { ...st, cwd });
      if ("ask" in r.v) return r.v;
      if (r.cd === null) back = true;
      else if (r.cd) {
        moved = true;
        to.push(r.cd);
      }
    }
    if (back) cwds = [...seen];
    else if (moved) {
      const sure = segs[n + 1]?.before === "&&";
      cwds = [...new Set(sure ? to : [...cwds, ...to])];
      for (const c of to) seen.add(c);
    }
    if (cwds.length > 12) return ask("It changes folder too often to follow.");
  }
  return OK;
}
