// Where the reading of a command stands (parse.ts): the parts read so far, the part and the word being read, a
// redirect waiting for its target, and the steps that add to them.
import { closing } from "./parse-text";
import type { Seg, Shell, Word } from "./types";

const strong = (b: string) => b === "(" || b === ")" || b === "||";

export class Lexer {
  segs: Seg[] = [];
  seg: Seg = { words: [], redirects: [], before: "" };
  w: Word | null = null;
  start = 0;
  redirect: string | null = null;
  bad = "";

  constructor(
    readonly src: string,
    readonly shell: Shell,
    readonly loose: boolean,
    readonly heredocs: { quoted: boolean; body: string }[],
  ) {}

  put(c: string, quoted = false, at = 0) {
    if (!this.w) {
      this.w = { text: "", raw: "", quoted: false, vars: [] };
      this.start = at;
    }
    this.w.text += c;
    if (quoted) this.w.quoted = true;
  }

  endWord(at: number) {
    if (!this.w) return;
    this.w.raw = this.src.slice(this.start, at);
    if (this.redirect) {
      this.seg.redirects.push({ op: this.redirect, target: this.w });
      this.redirect = null;
    } else this.seg.words.push(this.w);
    this.w = null;
  }

  endSeg(next: string, at: number) {
    this.endWord(at);
    if (this.redirect) this.bad = "It has a redirect (>) that leads nowhere.";
    const seg = this.seg;
    const empty = !seg.words.length && !seg.redirects.length && !seg.heredoc;
    if (!empty) this.segs.push(seg);
    this.seg = { words: [], redirects: [], before: empty && strong(seg.before) && !strong(next) ? seg.before : next };
  }

  /** (Attended.) A command inside the command, opening at `i` ("$(" or a backtick): kept with its word, to be judged
   *  as the command it is; what comes out of it isn't known, like a variable's value. Returns where it ends (0: it
   *  can't be read). "$((1 + 2))" is a sum: a number. */
  inner(i: number, quoted: boolean): number {
    if (!this.loose) return 0;
    const src = this.src;
    const tick = src[i] === "`",
      open = tick ? i : i + 1,
      end = tick ? src.indexOf("`", i + 1) : closing(src, open);
    if (end < 0) return 0;
    const body = src.slice(open + 1, end);
    if (body.includes("\u0001")) return 0;
    if (!tick && /^\([\w\s+\-*\/%$<>=!&|^~?:,()]*\)$/.test(body)) {
      this.put("1", quoted, i);
      return end + 1;
    }
    this.put("$(…)", quoted, i);
    this.w!.vars.push("(…)");
    (this.w!.subs ||= []).push(body);
    return end + 1;
  }

  /** A variable at `i` ("$NAME", "${NAME}", "$env:NAME", "$?"): its length, 0 when there is none. */
  variable(i: number): number {
    const m = (
      this.shell === "ps" ? /^\$(\{[^}]*\}|[A-Za-z_][\w:]*|[?$^])/ : /^\$(\{[^}]*\}|[A-Za-z_]\w*|[?!$@*#0-9-])/
    ).exec(this.src.slice(i, i + 200));
    if (!m) return 0;
    this.put(m[0], false, i);
    this.w!.vars.push(m[1].replace(/^\{|\}$/g, ""));
    return m[0].length;
  }

  /** cmd's %NAME% at `i`: its length, 0 when there is none. */
  cmdVariable(i: number, at = 0): number {
    const m = /^%([A-Za-z_~][\w()~]*)%?/.exec(this.src.slice(i, i + 80));
    if (!m) return 0;
    this.put(m[0], false, at);
    this.w!.vars.push(m[1]);
    return m[0].length;
  }
}
