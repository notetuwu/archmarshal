// Text in quotes, as the shell reads it (parse.ts): '…' taken as it is (PowerShell's '' is one quote), "…" with its
// escapes, variables and commands inside. Each returns where the quote ends, or why it can't be read.
import type { Lexer } from "./parse-state";

/** '…' opening at `i`. */
export function singleQuoted(L: Lexer, i: number): number | string {
  L.put("", true, i);
  for (i++; ; i++) {
    if (i >= L.src.length) return "It has a quote that doesn't close.";
    if (L.src[i] === "'") {
      if (L.shell === "ps" && L.src[i + 1] === "'") {
        L.put("'");
        i++;
        continue;
      }
      i++;
      break;
    }
    L.put(L.src[i]);
  }
  return i;
}

/** "…" opening at `i`. */
export function doubleQuoted(L: Lexer, i: number): number | string {
  L.put("", true, i);
  for (i++; ;) {
    if (i >= L.src.length) return "It has a quote that doesn't close.";
    const d = L.src[i];
    if (d === '"') {
      if (L.shell !== "bash" && L.src[i + 1] === '"') {
        L.put('"');
        i += 2;
        continue;
      }
      i++;
      break;
    }
    if (L.shell === "bash" && d === "\\" && /["\\$`\n]/.test(L.src[i + 1] || "")) {
      if (L.src[i + 1] !== "\n") L.put(L.src[i + 1]);
      i += 2;
      continue;
    }
    if (L.shell === "bash" && d === "`") {
      const e = L.inner(i, true);
      if (!e) return "It runs a command inside the command (backticks), which can't be checked.";
      i = e;
      continue;
    }
    if (L.shell === "ps" && d === "`") {
      L.put(L.src[i + 1] || "");
      i += 2;
      continue;
    }
    if (L.shell !== "cmd" && d === "$") {
      if (L.src[i + 1] === "(") {
        const e = L.inner(i, true);
        if (!e) return "It runs a command inside the command ($(…)), which can't be checked.";
        i = e;
        continue;
      }
      const n = L.variable(i);
      if (n) {
        i += n;
        continue;
      }
    }
    if (L.shell === "cmd" && d === "%") {
      const n = L.cmdVariable(i);
      if (n) {
        i += n;
        continue;
      }
    }
    L.put(d);
    i++;
  }
  return i;
}
