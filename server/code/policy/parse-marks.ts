// Two marks of a command that take more than a character to read (parse.ts): a PowerShell block { … } (or a table
// @{ … }), and a redirect (< > >> 2>&1 <<<). Each returns where reading goes on, or why it can't be read.
import type { Lexer } from "./parse-state";
import type { Word } from "./types";

/** PowerShell: the block that opens at `i`. */
export function psBlock(L: Lexer, i: number): number | string {
  let depth = 0,
    j = i,
    q = "";
  for (; j < L.src.length; j++) {
    const d = L.src[j];
    if (q) {
      if (d === q) q = "";
      continue;
    }
    if (d === "'" || d === '"') q = d;
    else if (d === "{") depth++;
    else if (d === "}" && --depth === 0) break;
  }
  if (j >= L.src.length) return "It has a block ({) that doesn't close.";
  const inner = L.src.slice(i + 1, j);
  if (L.w && (L.w as Word).text === "@") {
    (L.w as Word).data = true;
    (L.w as Word).text += `{${inner}}`;
  } else {
    L.endWord(i);
    L.put(inner, true, i);
    L.w!.block = true;
    L.endWord(j + 1);
  }
  return j + 1;
}

/** A redirect at `i` (`c` is "<" or ">"). */
export function redirectAt(L: Lexer, i: number, c: string, next: string | undefined): number | string {
  // (A number just before it says which output: "2>".)
  const fd = L.w as Word | null;
  if (fd && /^(\d|\*)$/.test(fd.text) && !fd.quoted) L.w = null;
  else L.endWord(i);
  if (L.redirect) {
    L.bad = "It has a redirect (>) that leads nowhere.";
    return i;
  }
  if (next === "(") return "It runs a command inside the command (<(…)), which can't be checked.";
  if (c === "<") {
    if (L.src.startsWith("<<<", i)) {
      L.redirect = "<<<";
      return i + 3;
    }
    if (next === "<") return "It has a text block (<<) that can't be read.";
    L.redirect = "<";
    return i + 1;
  }
  let op = ">";
  i++;
  if (L.src[i] === ">") {
    op = ">>";
    i++;
  }
  if (L.src[i] === "|") i++;
  if (L.src[i] === "&") {
    // (To another output of its own, "2>&1": nothing is written anywhere.)
    const m = /^&(\d+|-)/.exec(L.src.slice(i, i + 6));
    if (m) return i + m[0].length;
    i++;
  }
  L.redirect = op;
  return i;
}
