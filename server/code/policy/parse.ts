// Reading a command as the shell would: its parts (what's joined by && || ; | & and new lines), each as words with
// the quotes taken off, and its redirects. Quotes, blocks and redirects are read in parse-quotes.ts and parse-marks.ts.
import { psBlock, redirectAt } from "./parse-marks";
import { doubleQuoted, singleQuoted } from "./parse-quotes";
import { Lexer } from "./parse-state";
import { liftHeredocs } from "./parse-text";
import type { Seg, Shell, Word } from "./types";

/** A command as its parts: what's joined by && || ; | & and new lines, each part as words (quotes taken off) and
 *  redirects. A string instead: why it can't be read. */
export function parse(src: string, shell: Shell, loose = false): Seg[] | string {
  const heredocs: { quoted: boolean; body: string }[] = [];
  if (shell === "bash" && src.includes("<<")) {
    const lifted = liftHeredocs(src, heredocs);
    if (lifted === null) return "It has a text block (<<) that doesn't end.";
    src = lifted;
  }
  const L = new Lexer(src, shell, loose, heredocs);
  for (let i = 0; i < L.src.length && !L.bad;) {
    const c = L.src[i],
      next = L.src[i + 1];
    if (c === "\u0001") {
      const end = L.src.indexOf("\u0001", i + 1);
      L.seg.heredoc = L.heredocs[Number(L.src.slice(i + 1, end))];
      i = end + 1;
      continue;
    }
    if ((c === "'" && L.shell !== "cmd") || c === '"') {
      const end = c === '"' ? doubleQuoted(L, i) : singleQuoted(L, i);
      if (typeof end === "string") return end;
      i = end;
      continue;
    }
    if (c === "\\" && L.shell === "bash") {
      if (next === "\n") {
        i += 2;
        continue;
      }
      if (next === "\r" && L.src[i + 2] === "\n") {
        i += 3;
        continue;
      }
      // (Before anything else it is part of a Windows path, and stays.)
      if (next && /[\s"'\\;|&<>()$#*?[\]{}~!`]/.test(next)) {
        L.put(next, true, i);
        i += 2;
        continue;
      }
      L.put(c, false, i);
      i++;
      continue;
    }
    if (c === "`") {
      if (L.shell === "bash") {
        const e = L.inner(i, false);
        if (!e) return "It runs a command inside the command (backticks), which can't be checked.";
        i = e;
        continue;
      }
      if (L.shell === "ps") {
        if (next === "\n") i += 2;
        else if (next === "\r" && L.src[i + 2] === "\n") i += 3;
        else {
          L.put(next || "", true, i);
          i += 2;
        }
        continue;
      }
    }
    if (c === "^" && L.shell === "cmd") {
      if (next === "\n") i += 2;
      else {
        L.put(next || "", true, i);
        i += 2;
      }
      continue;
    }
    if (c === "$" && L.shell !== "cmd") {
      if (next === "(") {
        const e = L.inner(i, false);
        if (!e) return "It runs a command inside the command ($(…)), which can't be checked.";
        i = e;
        continue;
      }
      const n = L.variable(i);
      if (n) {
        i += n;
        continue;
      }
      L.put(c, false, i);
      i++;
      continue;
    }
    if (c === "%" && L.shell === "cmd") {
      const n = L.cmdVariable(i, i);
      if (n) {
        i += n;
        continue;
      }
    }
    if (c === " " || c === "\t" || (c === "," && L.shell === "ps")) {
      L.endWord(i);
      i++;
      continue;
    }
    if (c === "\n" || c === "\r") {
      L.endSeg(";", i);
      i++;
      continue;
    }
    if (c === "#" && !L.w && L.shell !== "cmd") {
      while (i < L.src.length && L.src[i] !== "\n") i++;
      continue;
    }
    if (c === ";") {
      L.endSeg(";", i);
      i++;
      continue;
    }
    if (c === "&") {
      if (next === "&") {
        L.endSeg("&&", i);
        i += 2;
        continue;
      }
      if (next === ">" && L.shell === "bash") {
        L.endWord(i);
        L.redirect = L.src[i + 2] === ">" ? "&>>" : "&>";
        i += L.redirect.length;
        continue;
      }
      // (PowerShell's "run this": & "C:\path\program.exe" …)
      if (L.shell === "ps" && !L.w && !L.seg.words.length) {
        i++;
        continue;
      }
      L.endSeg("&", i);
      i++;
      continue;
    }
    if (c === "|") {
      if (next === "|") {
        L.endSeg("||", i);
        i += 2;
      } else {
        L.endSeg("|", i);
        i += next === "&" ? 2 : 1;
      }
      continue;
    }
    // (PowerShell: ".Delete(" right after something is a call on it, not a look at it.)
    if (c === "(" && L.shell === "ps" && L.w && /^\.\w+$/.test((L.w as Word).text))
      return "It calls a method on something (.Name(…)), which can't be checked.";
    if (c === "(" || c === ")") {
      L.endSeg(c, i);
      i++;
      continue;
    }
    if ((c === "{" && L.shell === "ps") || c === "<" || c === ">") {
      const end = c === "{" ? psBlock(L, i) : redirectAt(L, i, c, next);
      if (typeof end === "string") return end;
      i = end;
      continue;
    }
    L.put(c, false, i);
    i++;
  }
  if (L.bad) return L.bad;
  L.endSeg("", L.src.length);
  return L.bad || L.segs;
}
