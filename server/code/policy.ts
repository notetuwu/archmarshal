// What a chat in "Keep going" (CodeAllow "loop", shared/loop.ts) may do without asking. It runs unattended in a copy of
// its own, so the usual work there is never asked: reading, changing files, the project's own tools (package managers,
// node, python, cargo, build and test runners), git that stays on this computer, starting the app here. Anything that
// leaves the copy or this computer, or changes the computer itself, is asked first, and the run waits for the answer.
// Claude Code's own judgement of that doesn't run with a local model, so this is ours.
//
// It is a reading of the command's text, not a sandbox: a program of the project (node -e "…", npm test, ./build.sh)
// can do whatever its code does, as it could when the person runs it themselves; and a link inside the copy that
// points outside it isn't seen. What it does see: every program named in a command (through &&, ;, |, bash -c,
// cmd /c, powershell -c, find -exec, xargs), every path and address given to them, every redirect. What it can't read
// with certainty ($(…), backticks, a variable in a path, a program it doesn't know) is asked.
//
// "Edit automatically" (CodeAllow "edits") is judged here too, more loosely (`attended`): the person is at the chat and
// it works in the project's own folder, so it is asked only what is risky, as Claude Code's own auto mode does. There
// reading goes anywhere but where keys and sign-ins are kept; the web may be read (searching, fetching, git fetch and
// pull, gh's looks); a command inside a command ($(…)) is read as the command it is; and a value only known when it
// runs ($NAME) is fine for a program that reads or is the project's own tool. Still asked there: sending or publishing
// (git push, a POST to another computer, deploys), throwing away work that isn't committed (git reset --hard, git
// clean, git checkout .), changing anything outside the chat's folders or the computer itself, administrator rights,
// ending programs by name, opening windows, and a program it doesn't know.
//
// All of it is pure (nothing is run or read from disk): tests/policy.test.ts.
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface PolicyCtx {
  /** The chat's copy (where commands start, and the only place it may change). */
  cwd: string;
  /** Every folder the chat may read: the copy, the project's folder, the project's other folders. */
  roots: string[];
  /** Whether a path is one of the files kept from the model (scope.ts). */
  hidden?: (file: string) => boolean;
  /** Programs the person allowed for good in this chat ("Always allow" on a program this didn't know). */
  trusted?: string[];
  home?: string;
  /** The computer's folder for temporary files (the harness keeps the output of its background commands there). */
  temp?: string;
  /** "Edit automatically": the person is at the chat, so only what's risky is asked (see above). */
  attended?: boolean;
  /** The folders it may change (left out: only `cwd`). */
  writable?: string[];
  /** Plan mode (judgeLook): only what reads goes, read as loosely as `attended`; what changes things, installs, runs
   *  the project's tools or reaches the network, and what can't be told, is refused. */
  readOnly?: boolean;
}
/** `ask`: why, in plain words (shown where the person is asked). `program`: it was asked only because this program
 *  isn't known here, so an "always" can let the program through from then on. */
export type Verdict = { allow: true } | { ask: string; program?: string };

const WIN = process.platform === "win32";
const OK: Verdict = { allow: true };
const ask = (why: string, program?: string): Verdict => ({ ask: why, ...(program ? { program } : {}) });
const short = (s: string, n = 70) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// ---- Addresses and paths ---------------------------------------------------------------------------------------------

/** Whether an address is this computer's own. */
export function isLocalUrl(url: string): boolean {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `http://${url}`);
    if (u.username || u.password) return false;
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return (
      h === "localhost" || h.endsWith(".localhost") || /^127(\.\d{1,3}){3}$/.test(h) || h === "::1" || h === "0.0.0.0"
    );
  } catch {
    return false;
  }
}
const isUrl = (t: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(t);
const DEVICES = new Set([
  "/dev/null",
  "/dev/stdout",
  "/dev/stderr",
  "/dev/stdin",
  "/dev/tty",
  "nul",
  "con",
  "$null",
  "-",
]);

type Shell = "bash" | "ps" | "cmd";
interface St {
  ctx: PolicyCtx;
  cwd: string;
  shell: Shell;
  depth: number;
  loose?: boolean;
  /** Variables that only ever hold a number (a loop's counter). */ nums?: Set<string>;
}

/** A word of a command as a full path (null: not a file, an address or a device). */
function toPath(t: string, st: St): string | null {
  if (DEVICES.has(t.toLowerCase())) return null;
  if (/^file:/i.test(t)) {
    try {
      return path.resolve(fileURLToPath(t));
    } catch {
      return path.resolve("/", "not-a-path");
    }
  }
  if (isUrl(t)) return null;
  const home = st.ctx.home || os.homedir();
  if (t === "~") return home;
  if (/^~[\\/]/.test(t)) return path.resolve(home, t.slice(2));
  if (t.startsWith("~")) return path.resolve(home, "..", t.slice(1));
  // (Git Bash writes a drive as /c/…, and the temporary folder as /tmp.)
  if (WIN && st.shell === "bash" && /^\/tmp(\/|$)/.test(t)) return path.resolve(st.ctx.temp || os.tmpdir(), t.slice(5));
  if (WIN && st.shell === "bash") t = t.replace(/^\/([a-zA-Z])(\/|$)/, "$1:/");
  // ("C:file" is relative to that drive's own current folder: read as its top.)
  if (WIN && /^[a-zA-Z]:(?![\\/])/.test(t)) t = `${t.slice(0, 2)}/${t.slice(2)}`;
  return path.resolve(st.cwd, t);
}
const inside = (root: string, full: string) => {
  const rel = path.relative(path.resolve(root), full);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};
/** Where a path is: in the chat's copy, in another of its folders (to read), or outside them. */
function region(full: string, ctx: PolicyCtx): "copy" | "roots" | "outside" {
  if (inside(ctx.cwd, full)) return "copy";
  return ctx.roots.some((r) => inside(r, full)) ? "roots" : "outside";
}
/** The output of a background command the harness itself started for the chat (it keeps those as
 *  <temp>/claude/…/tasks/<id>.output, and the model reads them to see whether its server is up). Reading only. */
function taskOutput(full: string, ctx: PolicyCtx): boolean {
  const rel = path.relative(path.resolve(ctx.temp || os.tmpdir(), "claude"), full);
  return (
    !!rel &&
    rel !== ".." &&
    !rel.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(rel) &&
    /(^|[\\/])tasks[\\/][\w.-]+\.output$/.test(rel)
  );
}
/** One path given to a program: may it be read ("read": anywhere in the chat's folders) or changed ("write": the copy only)? */
function checkPath(t: string, mode: "read" | "write", st: St): Verdict | null {
  if (!t) return null;
  if (st.ctx.hidden?.(t)) return ask("It names a file that's kept from the model (the project's settings).");
  const full = toPath(t, st);
  if (!full) return null;
  if (st.ctx.hidden?.(full)) return ask("It names a file that's kept from the model (the project's settings).");
  // (Braces are spread out by the shell before the program sees them: "{..,x}" is two paths, one of them outside.)
  if (/[{},;]/.test(t) && t.includes(".."))
    return ask(`It names a path that can't be read with certainty: ${short(t)}`);
  const at = region(full, st.ctx);
  if (at === "outside" && mode === "read" && taskOutput(full, st.ctx)) return null;
  if (st.ctx.attended) {
    if (mode === "read")
      return at === "outside" && isPrivate(full)
        ? ask(`It reads a place where keys and sign-ins are kept: ${short(full)}`)
        : null;
    if ((st.ctx.writable || [st.ctx.cwd]).some((r) => inside(r, full)) || inside(st.ctx.temp || os.tmpdir(), full))
      return null;
    return ask(`It would change something outside this chat's folders: ${short(full)}`);
  }
  if (at === "outside") return ask(`It names a path outside this chat's folders: ${short(full)}`);
  if (at === "roots" && mode === "write" && !st.ctx.writable?.some((r) => inside(r, full)))
    return ask(`It would change something outside its own copy: ${short(full)}`);
  return null;
}
/** Where keys and sign-ins are kept on a computer (by the path's own words). */
const PRIVATE =
  /(^|\/)(\.ssh|\.aws|\.azure|\.gnupg|\.kube|\.docker|\.config\/(gh|gcloud|op)|\.npmrc|\.netrc|\.pypirc|\.git-credentials|\.env(\.[\w.-]+)?|id_(rsa|ed25519|ecdsa|dsa)[^/]*|[^/]*\.(pem|key|pfx|p12|kdbx|ppk)|\.?credentials(\.\w+)?|secrets?(\.\w+)?|login data|cookies|microsoft\/(credentials|protect|vault)|etc\/(shadow|sudoers)|keychains?)(\/|$)/i;
const isPrivate = (p: string) => PRIVATE.test(p.replace(/\\/g, "/"));
/** A setting's name that tells it holds a key. */
const SECRET_NAME = /key|token|secret|passw|credential|auth|cookie|session/i;

// ---- Reading a command -----------------------------------------------------------------------------------------------

interface Word {
  text: string;
  raw: string;
  /** Some of it stood in quotes (or behind a backslash): never a keyword or an operator. */
  quoted: boolean;
  /** The variables in it ($NAME, %NAME%), which the shell fills in: their values aren't known here. */
  vars: string[];
  /** (Attended.) The commands that stand inside it ($(…), backticks): each is judged as the command it is. */
  subs?: string[];
  /** PowerShell: a script block { … } (its inside), or a table @{ … } (`data`). */
  block?: boolean;
  data?: boolean;
}
interface Seg {
  words: Word[];
  redirects: { op: string; target: Word }[];
  /** What stands before it: "" (the start), "&&", "||", ";", "|", "&", "(" or ")". */
  before: string;
  /** Text given to it as its input (<<EOF … EOF); `quoted`: taken as it is, nothing in it filled in by the shell. */
  heredoc?: { quoted: boolean; body: string };
}

/** Takes the texts given as input (<<EOF … EOF) out of a command, leaving a mark where each began. Null: one of them
 *  doesn't end. */
function liftHeredocs(src: string, found: { quoted: boolean; body: string }[]): string | null {
  const lines = src.split(/\r?\n/),
    out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const pending: { delim: string; dash: boolean; n: number }[] = [];
    out.push(
      lines[i].replace(
        /(?<!<)<<(-?)[ \t]*(?:'([^']+)'|"([^"]+)"|(\\?)([A-Za-z_][\w.-]*))(?!<)/g,
        (_m, dash, q1, q2, esc, bare) => {
          found.push({ quoted: q1 !== undefined || q2 !== undefined || !!esc, body: "" });
          pending.push({ delim: q1 ?? q2 ?? bare, dash: !!dash, n: found.length - 1 });
          return ` \u0001${found.length - 1}\u0001 `;
        },
      ),
    );
    for (const p of pending) {
      const body: string[] = [];
      let ended = false;
      while (++i < lines.length) {
        if ((p.dash ? lines[i].replace(/^\t+/, "") : lines[i]) === p.delim) {
          ended = true;
          break;
        }
        body.push(lines[i]);
      }
      if (!ended) return null;
      found[p.n].body = body.join("\n");
    }
  }
  return out.join("\n");
}

/** Where the bracket that opens at `open` closes (quotes and brackets inside it are stepped over). -1: nowhere. */
function closing(src: string, open: number): number {
  let depth = 0,
    q = "";
  for (let j = open; j < src.length; j++) {
    const d = src[j];
    if (q) {
      if (d === "\\" && q === '"') j++;
      else if (d === q) q = "";
      continue;
    }
    if (d === "\\") {
      j++;
      continue;
    }
    if (d === "'" || d === '"') q = d;
    else if (d === "(") depth++;
    else if (d === ")" && --depth === 0) return j;
  }
  return -1;
}

/** A command as its parts: what's joined by && || ; | & and new lines, each part as words (quotes taken off) and
 *  redirects. A string instead: why it can't be read. */
function parse(src: string, shell: Shell, loose = false): Seg[] | string {
  const heredocs: { quoted: boolean; body: string }[] = [];
  if (shell === "bash" && src.includes("<<")) {
    const lifted = liftHeredocs(src, heredocs);
    if (lifted === null) return "It has a text block (<<) that doesn't end.";
    src = lifted;
  }
  const segs: Seg[] = [],
    strong = (b: string) => b === "(" || b === ")" || b === "||";
  let seg: Seg = { words: [], redirects: [], before: "" },
    w: Word | null = null,
    start = 0,
    redirect: string | null = null,
    bad = "";
  const put = (c: string, quoted = false, at = 0) => {
    if (!w) {
      w = { text: "", raw: "", quoted: false, vars: [] };
      start = at;
    }
    w.text += c;
    if (quoted) w.quoted = true;
  };
  const endWord = (at: number) => {
    if (!w) return;
    w.raw = src.slice(start, at);
    if (redirect) {
      seg.redirects.push({ op: redirect, target: w });
      redirect = null;
    } else seg.words.push(w);
    w = null;
  };
  const endSeg = (next: string, at: number) => {
    endWord(at);
    if (redirect) bad = "It has a redirect (>) that leads nowhere.";
    const empty = !seg.words.length && !seg.redirects.length && !seg.heredoc;
    if (!empty) segs.push(seg);
    seg = { words: [], redirects: [], before: empty && strong(seg.before) && !strong(next) ? seg.before : next };
  };
  /** (Attended.) A command inside the command, opening at `i` ("$(" or a backtick): kept with its word, to be judged
   *  as the command it is; what comes out of it isn't known, like a variable's value. Returns where it ends (0: it
   *  can't be read). "$((1 + 2))" is a sum: a number. */
  const inner = (i: number, quoted: boolean): number => {
    if (!loose) return 0;
    const tick = src[i] === "`",
      open = tick ? i : i + 1,
      end = tick ? src.indexOf("`", i + 1) : closing(src, open);
    if (end < 0) return 0;
    const body = src.slice(open + 1, end);
    if (body.includes("\u0001")) return 0;
    if (!tick && /^\([\w\s+\-*\/%$<>=!&|^~?:,()]*\)$/.test(body)) {
      put("1", quoted, i);
      return end + 1;
    }
    put("$(…)", quoted, i);
    w!.vars.push("(…)");
    (w!.subs ||= []).push(body);
    return end + 1;
  };
  /** A variable at `i` ("$NAME", "${NAME}", "$env:NAME", "$?"): its length, 0 when there is none. */
  const variable = (i: number): number => {
    const m = (
      shell === "ps" ? /^\$(\{[^}]*\}|[A-Za-z_][\w:]*|[?$^])/ : /^\$(\{[^}]*\}|[A-Za-z_]\w*|[?!$@*#0-9-])/
    ).exec(src.slice(i, i + 200));
    if (!m) return 0;
    put(m[0], false, i);
    w!.vars.push(m[1].replace(/^\{|\}$/g, ""));
    return m[0].length;
  };
  for (let i = 0; i < src.length && !bad;) {
    const c = src[i],
      next = src[i + 1];
    if (c === "\u0001") {
      const end = src.indexOf("\u0001", i + 1);
      seg.heredoc = heredocs[Number(src.slice(i + 1, end))];
      i = end + 1;
      continue;
    }
    if (c === "'" && shell !== "cmd") {
      put("", true, i);
      for (i++; ; i++) {
        if (i >= src.length) return "It has a quote that doesn't close.";
        if (src[i] === "'") {
          if (shell === "ps" && src[i + 1] === "'") {
            put("'");
            i++;
            continue;
          }
          i++;
          break;
        }
        put(src[i]);
      }
      continue;
    }
    if (c === '"') {
      put("", true, i);
      for (i++; ;) {
        if (i >= src.length) return "It has a quote that doesn't close.";
        const d = src[i];
        if (d === '"') {
          if (shell !== "bash" && src[i + 1] === '"') {
            put('"');
            i += 2;
            continue;
          }
          i++;
          break;
        }
        if (shell === "bash" && d === "\\" && /["\\$`\n]/.test(src[i + 1] || "")) {
          if (src[i + 1] !== "\n") put(src[i + 1]);
          i += 2;
          continue;
        }
        if (shell === "bash" && d === "`") {
          const e = inner(i, true);
          if (!e) return "It runs a command inside the command (backticks), which can't be checked.";
          i = e;
          continue;
        }
        if (shell === "ps" && d === "`") {
          put(src[i + 1] || "");
          i += 2;
          continue;
        }
        if (shell !== "cmd" && d === "$") {
          if (src[i + 1] === "(") {
            const e = inner(i, true);
            if (!e) return "It runs a command inside the command ($(…)), which can't be checked.";
            i = e;
            continue;
          }
          const n = variable(i);
          if (n) {
            i += n;
            continue;
          }
        }
        if (shell === "cmd" && d === "%") {
          const m = /^%([A-Za-z_~][\w()~]*)%?/.exec(src.slice(i, i + 80));
          if (m) {
            put(m[0]);
            w!.vars.push(m[1]);
            i += m[0].length;
            continue;
          }
        }
        put(d);
        i++;
      }
      continue;
    }
    if (c === "\\" && shell === "bash") {
      if (next === "\n") {
        i += 2;
        continue;
      }
      if (next === "\r" && src[i + 2] === "\n") {
        i += 3;
        continue;
      }
      // (Before anything else it is part of a Windows path, and stays.)
      if (next && /[\s"'\\;|&<>()$#*?[\]{}~!`]/.test(next)) {
        put(next, true, i);
        i += 2;
        continue;
      }
      put(c, false, i);
      i++;
      continue;
    }
    if (c === "`") {
      if (shell === "bash") {
        const e = inner(i, false);
        if (!e) return "It runs a command inside the command (backticks), which can't be checked.";
        i = e;
        continue;
      }
      if (shell === "ps") {
        if (next === "\n") i += 2;
        else if (next === "\r" && src[i + 2] === "\n") i += 3;
        else {
          put(next || "", true, i);
          i += 2;
        }
        continue;
      }
    }
    if (c === "^" && shell === "cmd") {
      if (next === "\n") i += 2;
      else {
        put(next || "", true, i);
        i += 2;
      }
      continue;
    }
    if (c === "$" && shell !== "cmd") {
      if (next === "(") {
        const e = inner(i, false);
        if (!e) return "It runs a command inside the command ($(…)), which can't be checked.";
        i = e;
        continue;
      }
      const n = variable(i);
      if (n) {
        i += n;
        continue;
      }
      put(c, false, i);
      i++;
      continue;
    }
    if (c === "%" && shell === "cmd") {
      const m = /^%([A-Za-z_~][\w()~]*)%?/.exec(src.slice(i, i + 80));
      if (m) {
        put(m[0], false, i);
        w!.vars.push(m[1]);
        i += m[0].length;
        continue;
      }
    }
    if (c === " " || c === "\t" || (c === "," && shell === "ps")) {
      endWord(i);
      i++;
      continue;
    }
    if (c === "\n" || c === "\r") {
      endSeg(";", i);
      i++;
      continue;
    }
    if (c === "#" && !w && shell !== "cmd") {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (c === ";") {
      endSeg(";", i);
      i++;
      continue;
    }
    if (c === "&") {
      if (next === "&") {
        endSeg("&&", i);
        i += 2;
        continue;
      }
      if (next === ">" && shell === "bash") {
        endWord(i);
        redirect = src[i + 2] === ">" ? "&>>" : "&>";
        i += redirect.length;
        continue;
      }
      // (PowerShell's "run this": & "C:\path\program.exe" …)
      if (shell === "ps" && !w && !seg.words.length) {
        i++;
        continue;
      }
      endSeg("&", i);
      i++;
      continue;
    }
    if (c === "|") {
      if (next === "|") {
        endSeg("||", i);
        i += 2;
      } else {
        endSeg("|", i);
        i += next === "&" ? 2 : 1;
      }
      continue;
    }
    // (PowerShell: ".Delete(" right after something is a call on it, not a look at it.)
    if (c === "(" && shell === "ps" && w && /^\.\w+$/.test((w as Word).text))
      return "It calls a method on something (.Name(…)), which can't be checked.";
    if (c === "(" || c === ")") {
      endSeg(c, i);
      i++;
      continue;
    }
    if (c === "{" && shell === "ps") {
      let depth = 0,
        j = i,
        q = "";
      for (; j < src.length; j++) {
        const d = src[j];
        if (q) {
          if (d === q) q = "";
          continue;
        }
        if (d === "'" || d === '"') q = d;
        else if (d === "{") depth++;
        else if (d === "}" && --depth === 0) break;
      }
      if (j >= src.length) return "It has a block ({) that doesn't close.";
      const inner = src.slice(i + 1, j);
      if (w && (w as Word).text === "@") {
        (w as Word).data = true;
        (w as Word).text += `{${inner}}`;
      } else {
        endWord(i);
        put(inner, true, i);
        w!.block = true;
        endWord(j + 1);
      }
      i = j + 1;
      continue;
    }
    if (c === "<" || c === ">") {
      // (A number just before it says which output: "2>".)
      const fd = w as Word | null;
      if (fd && /^(\d|\*)$/.test(fd.text) && !fd.quoted) w = null;
      else endWord(i);
      if (redirect) {
        bad = "It has a redirect (>) that leads nowhere.";
        break;
      }
      if (next === "(") return "It runs a command inside the command (<(…)), which can't be checked.";
      if (c === "<") {
        if (src.startsWith("<<<", i)) {
          redirect = "<<<";
          i += 3;
          continue;
        }
        if (next === "<") return "It has a text block (<<) that can't be read.";
        redirect = "<";
        i++;
        continue;
      }
      let op = ">";
      i++;
      if (src[i] === ">") {
        op = ">>";
        i++;
      }
      if (src[i] === "|") i++;
      if (src[i] === "&") {
        // (To another output of its own, "2>&1": nothing is written anywhere.)
        const m = /^&(\d+|-)/.exec(src.slice(i, i + 6));
        if (m) {
          i += m[0].length;
          continue;
        }
        i++;
      }
      redirect = op;
      continue;
    }
    put(c, false, i);
    i++;
  }
  if (bad) return bad;
  endSeg("", src.length);
  return bad || segs;
}

// ---- The programs ----------------------------------------------------------------------------------------------------

const set = (s: string) => new Set(s.split(/\s+/).filter(Boolean));

/** Shell words that only steer what follows them. */
const KEYWORDS = set("if then else elif do while until ! { } time");
/** They do nothing outside the shell itself. */
const NOOP = set(
  ": true false exit return wait jobs fg bg unset shopt read local declare typeset ulimit umask break continue shift cls clear rem @echo chcp setlocal endlocal fi done esac sleep start-sleep date get-date pwd get-location gl whoami uname ver nproc uptime free id hostname set-strictmode history help man get-help tasklist ps get-process gps netstat lsof ss get-nettcpconnection get-command gcm which where.exe whereis type-path hash rehash",
);
/** What follows them is text, not paths (only their redirects matter). */
const TEXT = set(
  "echo printf write-host write-output write write-error write-warning write-verbose out-host oh out-null out-string format-table ft format-list fl convertto-json convertfrom-json measure-object measure select-object select sort-object group-object group get-unique where-object foreach-object foreach ? % out-default format-wide tee-object-none seq yes basename dirname",
);
/** They only read what they're given (anywhere in the chat's folders). */
const READ = set(
  "ls dir ll la cat type head tail wc sort uniq diff cmp file stat du df tree test [ [[ cut tr jq yq xxd hexdump od strings less more nl tac rev column comm md5sum sha1sum sha256sum shasum realpath readlink get-content gc get-childitem gci get-item gi test-path resolve-path split-path join-path get-filehash compare-object get-itemproperty where which command-v fd fc paste fold expand fmt pr look zcat bat exa eza cksum sum wc.exe",
);
/** They change files: only inside the copy. */
const WRITE = set(
  "mkdir md rmdir rd rm del erase cp copy xcopy robocopy mv move ren rename touch ln chmod chown chgrp icacls attrib tee truncate patch new-item ni remove-item ri copy-item cpi move-item mi rename-item rni set-content add-content ac out-file clear-content expand-archive compress-archive tee-object mklink install rsync-local dos2unix unix2dos",
);
const DELETES = set("rm del erase rmdir rd remove-item ri rimraf");
const COPIES = set("cp copy copy-item cpi xcopy robocopy");
/** The project's own tools: package managers, languages, build and test runners. */
const RUN =
  set(`npm pnpm yarn bun npx bunx pnpx uvx node nodejs deno tsx ts-node python python3 py pip pip3 uv poetry pytest cargo rustc go dotnet make cmake ninja gradle gradlew mvn mvnw
  tsc vite vitest jest mocha ava playwright cypress eslint prettier biome webpack rollup esbuild parcel next nuxt astro svelte-kit svelte-check tailwindcss sass postcss stylelint ruby bundle rake gem php composer
  java javac kotlinc gcc g++ cc clang clang++ nodemon http-server serve live-server sqlite3 tar unzip zip gzip gunzip 7z rimraf mkdirp cpx shx ncp concurrently wait-on kill-port start-server-and-test turbo nx lerna
  ruff black mypy flake8 pylint isort tox nox coverage pyright rustfmt gofmt golangci-lint prisma drizzle-kit sequelize knex typeorm tsup unbuild swc babel ncc pkgroll vue-tsc ng nest remix expo-doctor storybook lint-staged husky oxlint knip depcheck c8 nyc tap uvicorn gunicorn flask django-admin hypercorn streamlit alembic`);
/** Windows programs whose switches are written /x (so "/s" there is not a path). */
const SLASH = set(
  "taskkill tasklist cmd dir del erase rd rmdir copy xcopy robocopy move ren type findstr find where timeout start tree more sort fc attrib icacls netstat mklink md mkdir",
);

const NET = "It reaches other computers over the network",
  DEPLOY = "It's a tool that publishes to a server or changes one",
  SYSTEM = "It changes the computer itself, not just the project",
  ADMIN = "It asks for administrator rights",
  EXEC = "It runs text as a command, which can't be checked",
  WINDOW = "It would open a window on your screen",
  BYNAME = "It would end every program of that name on this computer, not only what it started";
const ASKED = new Map<string, string>();
for (const [why, names] of [
  [
    NET,
    "ssh scp sftp rsync ftp tftp nc ncat netcat telnet nslookup dig start-bitstransfer bitsadmin certutil gh hub glab test-netconnection tnc tracert traceroute",
  ],
  [
    DEPLOY,
    "vercel netlify netlify-cli flyctl fly wrangler firebase firebase-tools aws az gcloud gsutil kubectl helm terraform pulumi heroku railway surge ansible ansible-playbook doctl serverless cdk sam eb now gh-pages dokku render cap pm2-deploy shipit twine",
  ],
  [
    SYSTEM,
    "winget choco scoop apt apt-get dpkg yum dnf pacman brew snap msiexec reg regedit sc net net1 netsh schtasks at shutdown restart-computer stop-computer logoff format diskpart fsutil bcdedit setx wmic set-executionpolicy set-itemproperty new-itemproperty remove-itemproperty set-service stop-service start-service restart-service new-service register-scheduledtask systemctl service launchctl crontab mount umount mkfs fdisk chroot dd rustup nvm fnm volta pyenv asdf corepack sysctl useradd passwd takeown cacls dism sfc powercfg cipher vssadmin wevtutil add-mppreference set-mppreference new-netfirewallrule install-module install-package add-appxpackage pipx",
  ],
  [ADMIN, "sudo runas doas su gsudo pkexec"],
  [
    EXEC,
    "eval invoke-expression iex invoke-command icm trap mshta rundll32 regsvr32 cscript wscript osascript start-job",
  ],
  [WINDOW, "explorer open xdg-open invoke-item ii code cursor notepad msedge chrome firefox subl electron"],
  [BYNAME, "pkill killall"],
  ["It would show every setting of this computer's environment, which can hold keys", "printenv"],
] as const)
  for (const n of names.split(" ")) ASKED.set(n, why);

/** Git: what stays on this computer and in this copy. */
const GIT_READ = set(
  "status diff log show ls-files ls-tree rev-parse rev-list describe blame grep shortlog cat-file show-ref for-each-ref merge-base diff-tree diff-index diff-files name-rev check-ignore check-attr whatchanged count-objects reflog version help var range-diff",
);
const GIT_WRITE = set(
  "add commit branch checkout switch stash restore rm mv reset merge rebase cherry-pick revert tag init apply am format-patch clean bisect worktree config remote submodule symbolic-ref update-index notes",
);
const GIT_NET = set(
  "push pull fetch clone ls-remote send-email request-pull svn p4 daemon credential credential-store credential-cache credential-manager archive-remote lfs-fetch bundle-remote",
);
const GIT_KEYS =
  /^(core\.(sshcommand|fsmonitor|hookspath|editor|pager|gitproxy|askpass)|alias\.|credential\.|url\.|http\.|https\.|remote\.|protocol\.|filter\.|diff\..*\.(textconv|command)|merge\..*\.driver|gpg\.|sequence\.editor|pager\.|browser\.|include\.|includeif\.|uploadpack\.|receive\.|init\.templatedir|user\.signingkey|commit\.gpgsign)/i;
/** Values after these aren't paths (a message, a pattern). */
const GIT_TEXT = set(
  "-m --message --grep --author --committer -S -G --format --pretty --date --since --until --after --before -e --reason --onto -n --max-count -U --unified --skip -L --diff-filter --abbrev -b -B -c -t --track -u --set-upstream-to",
);

/** A name of a script or a target that publishes rather than builds. */
const PUBLISHES = /(^|[:_.-])(deploy|publish|release|ship|upload)($|[:_.-])/i;

const lower = (w: Word | undefined) => (w ? w.text.toLowerCase() : "");
const isFlag = (w: Word) => !w.quoted && /^-/.test(w.text);
/** The words that aren't switches; after `valued` switches the next word is left out too. */
function positionals(args: Word[], valued?: Set<string>): Word[] {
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
function checkArgs(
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
function block(w: Word, st: St): Verdict | null {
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
function checkDeletes(args: Word[], st: St): Verdict | null {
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
function programOf(w: Word): { name: string; dir: boolean } {
  const t = w.text.replace(/^["']|["']$/g, ""),
    dir = /[\\/]/.test(t);
  return { name: (dir ? t.split(/[\\/]/).pop() || "" : t).toLowerCase().replace(/\.(exe|cmd|bat|com)$/, ""), dir };
}

/** npm, pnpm, yarn, bun. */
function packageManager(name: string, args: Word[], st: St): Verdict {
  const words = positionals(
      args,
      set("--prefix -C --cwd --dir --filter -F -w --workspace --registry --cache --userconfig"),
    ),
    sub = lower(words[0]),
    second = lower(words[1]);
  if (args.some((a) => /^(-g|--global|--location=global)$/.test(a.text)) || (name === "yarn" && sub === "global"))
    return ask("It installs something for the whole computer, not just the project.");
  if (
    set(
      "publish login logout adduser add-user token owner access unpublish deprecate dist-tag star profile team org hook whoami link unlink upgrade self-update",
    ).has(sub) &&
    !(sub === "upgrade" && name !== "bun")
  )
    return ask(`It publishes, signs in or changes the computer's own setup (${name} ${sub}).`);
  if (set("bugs docs repo home fund").has(sub) && name === "npm") return ask(`${WINDOW} (${name} ${sub}).`);
  if ((sub === "config" || sub === "set" || sub === "c") && !set("get list ls").has(second))
    return ask(`It changes ${name}'s settings for the whole computer.`);
  if (args.some((a) => /^--(registry|userconfig|globalconfig)\b/.test(a.text)))
    return ask(`It points ${name} at another server or settings file.`);
  if (sub === "exec" || sub === "dlx" || sub === "x")
    return runPackage(name, args.slice(args.indexOf(words[0]) + 1), st);
  const script = sub === "run" || sub === "run-script" ? second : sub;
  if (PUBLISHES.test(script)) return ask(`By its name, the project's script "${script}" publishes or deploys.`);
  return checkArgs(args, "write", st) || OK;
}

/** npx and its like: a package's program, fetched if need be. Judged as the program it is. */
function runPackage(name: string, args: Word[], st: St): Verdict {
  let i = 0;
  for (; i < args.length; i++) {
    const t = args[i].text;
    if (args[i].quoted || !t.startsWith("-")) break;
    if (t === "--") {
      i++;
      break;
    }
    if (t === "-c" || t === "--call")
      return args[i + 1] ? judgeText(args[i + 1].text, { ...st, depth: st.depth + 1 }) : OK;
    if (/^(-p|--package|--from|--with|--python)$/.test(t)) i++;
  }
  if (i >= args.length) return OK;
  const inner = args.slice(i),
    pkg = inner[0].text.replace(/(?!^)@[^/]*$/, "").toLowerCase();
  return program({ ...inner[0], text: pkg }, inner.slice(1), { ...st, loose: true }, null);
}

function git(args: Word[], st: St): Verdict {
  let i = 0;
  const pre: Word[] = [];
  for (; i < args.length; i++) {
    const t = args[i].text;
    if (!t.startsWith("-") || args[i].quoted) break;
    if (t === "-c") {
      const kv = args[++i]?.text || "";
      if (GIT_KEYS.test(kv))
        return ask(`It sets a git option that can run a program or reach a server (${short(kv, 40)}).`);
    } else if (t === "-C" || t === "--git-dir" || t === "--work-tree" || t === "--namespace") {
      if (args[i + 1]) pre.push(args[++i]);
    } else if (/^--(git-dir|work-tree)=/.test(t)) pre.push({ ...args[i], text: t.replace(/^[^=]+=/, "") });
    else if (t.startsWith("--exec-path") && t.includes("=")) return ask("It points git at other programs.");
  }
  const sub = lower(args[i]),
    rest = args.slice(i + 1),
    words = positionals(rest),
    first = lower(words[0]);
  if (!sub) return OK;
  const loose = !!st.ctx.attended,
    has = (re: RegExp) => rest.some((a) => !a.quoted && re.test(a.text));
  // (Attended: fetching is reading; sending is asked.)
  const fetches = loose && set("fetch pull clone ls-remote").has(sub);
  if (GIT_NET.has(sub) && !fetches)
    return ask(
      sub === "push"
        ? `It sends the work to a server (git push${has(/^(-f|--force|--force-with-lease|--mirror|--delete|-d)/) ? ", and overwrites or deletes what's there" : ""}).`
        : `It reaches a server (git ${sub}): nothing leaves this computer without your OK.`,
    );
  if (loose) {
    // What throws away work that isn't committed, in a folder the person works in too.
    const all = words.some((w) => /^(\.|\*|:\/|\.\/)$/.test(w.text));
    if (sub === "reset" && has(/^--(hard|merge|keep)$/))
      return ask("It throws away the changes that aren't committed (git reset --hard).");
    if (sub === "clean" && !has(/^(-n|--dry-run)$/) && !has(/^-[a-zA-Z]*n/))
      return ask("It deletes the files git doesn't know yet (git clean).");
    if (
      (sub === "checkout" || sub === "restore") &&
      (all || has(/^(-f|--force)$/)) &&
      !(sub === "restore" && has(/^(--staged|-S)$/) && !has(/^(--worktree|-W)$/))
    )
      return ask(`It throws away the changes that aren't committed (git ${sub} ${all ? "." : "--force"}).`);
    if (sub === "switch" && has(/^(-f|--force|--discard-changes)$/))
      return ask("It throws away the changes that aren't committed (git switch --force).");
    if (sub === "stash" && first === "clear") return ask("It throws away all stashed work.");
    if (sub === "branch" && has(/^(-D|-[a-zA-Z]*f|--force)$/))
      return ask("It deletes or moves a branch by force, with what's only on it.");
    if (sub === "worktree" && set("remove prune move").has(first))
      return ask("It removes or moves a copy of the project (git worktree).");
    if (
      sub === "filter-branch" ||
      sub === "gc" ||
      sub === "prune" ||
      (sub === "reflog" && (first === "expire" || first === "delete")) ||
      (sub === "update-ref" && has(/^-d$/))
    )
      return ask("It rewrites or throws away history.");
  }
  const read = GIT_READ.has(sub) || (fetches && sub === "ls-remote");
  if (fetches) return checkArgs(pre, "read", st) || checkArgs(rest, "write", st) || OK;
  if (!read && !GIT_WRITE.has(sub)) return ask(`"git ${sub}" isn't a git command this mode knows, so it asks first.`);
  if (sub === "remote" && words.length && first !== "get-url" && !(loose && (first === "show" || first === "-v")))
    return ask("It changes or asks the servers this project is tied to (git remote).");
  if (
    sub === "submodule" &&
    first !== "status" &&
    first !== "" &&
    !(loose && set("update init sync summary").has(first))
  )
    return ask("It fetches or changes other repositories (git submodule).");
  if (sub === "config") {
    if (has(/^--(global|system|file|edit)$|^-e$|^-f$/)) return ask("It changes git's settings for the whole computer.");
    if (words.some((w) => GIT_KEYS.test(w.text)))
      return ask(
        `It sets a git option that can run a program or reach a server (${short(words.find((w) => GIT_KEYS.test(w.text))!.text, 40)}).`,
      );
    return OK;
  }
  // (The copy shares its history with the project itself: what's there besides its own work is the person's.)
  if (!loose && sub === "branch" && has(/^(-[dDmMfc]+|--delete|--move|--force|--copy)$/))
    return ask("It deletes, moves or renames a branch, and the project's own branches are shared with this copy.");
  if (sub === "tag" && has(/^(-d|--delete|-f|--force)$/)) return ask("It deletes or moves a tag of the project.");
  if (!loose && sub === "stash" && (first === "clear" || first === "drop"))
    return ask("It throws away stashed work, and the stash is shared with the project itself.");
  if (!loose && sub === "worktree" && first !== "list")
    return ask("It adds or removes copies of the project (git worktree).");
  if (sub === "reflog" && (first === "expire" || first === "delete"))
    return ask("It throws away history the project shares with this copy.");
  if (sub === "symbolic-ref" && words.length > 1) return ask("It moves what a branch name points at.");
  if (sub === "bisect" && first === "run") return judgeWords(words.slice(1), st);
  if ((sub === "rebase" || sub === "am") && has(/^(-x|--exec)/))
    return ask("It runs a command at every step of a rebase, which can't be checked.");
  const skip = new Set<number>();
  rest.forEach((a, n) => {
    if (!a.quoted && GIT_TEXT.has(a.text)) skip.add(n + 1);
  });
  if (sub === "grep" || sub === "log" || sub === "commit" || sub === "tag" || sub === "stash")
    rest.forEach((a, n) => {
      if (a.quoted && /\s/.test(a.text)) skip.add(n);
    });
  return checkArgs(pre, read ? "read" : "write", st) || checkArgs(rest, read ? "read" : "write", st, { skip }) || OK;
}

/** (Attended.) GitHub's own tool: looking is fine, anything that changes what's there is asked. */
function github(args: Word[]): Verdict {
  const words = positionals(
      args,
      set(
        "-R --repo -L --limit --json -q --jq -t --template -s --state -B --base -H --head -b --branch -w --workflow -S --search --hostname",
      ),
    ),
    sub = lower(words[0]),
    second = lower(words[1]);
  // (gh api: a look unless it's given something to send, or told another way than GET.)
  const sends = args.some(
    (a, n) =>
      !a.quoted &&
      (/^(-f|-F|--field|--raw-field|--input)(=|$)/.test(a.text) ||
        (/^(-X|--method)(=|$)/.test(a.text) &&
          !/^get$/i.test(a.text.includes("=") ? a.text.split("=")[1] : args[n + 1]?.text || ""))),
  );
  const looks =
    !sub ||
    sub === "status" ||
    sub === "search" ||
    sub === "help" ||
    sub === "version" ||
    (set("pr issue run repo release workflow cache label gist project ruleset variable codespace org").has(sub) &&
      set("view list status diff checks watch ls").has(second)) ||
    (sub === "auth" && second === "status") ||
    (sub === "api" && !sends);
  return looks
    ? OK
    : ask(`It changes something on GitHub, or signs in there (gh ${sub}${second ? ` ${short(second, 20)}` : ""}).`);
}

/** curl, wget, Invoke-WebRequest: only to this computer. */
function fetcher(name: string, args: Word[], st: St): Verdict {
  // (Switches that take a value, so the value isn't read as the address; `files`: the value is a file.)
  const wget = name === "wget";
  const valued = wget
    ? set(
        "-O --output-document -o --output-file -P --directory-prefix -t --tries -T --timeout -U --user-agent --header --post-data --post-file --method --body-data -w --wait -a -Q -l",
      )
    : set(
        "-X --request -H --header -d --data --data-raw --data-binary --data-urlencode --json -o --output -u --user -A --user-agent -e --referer -b --cookie -c --cookie-jar -F --form -m --max-time --connect-timeout -w --write-out --retry --retry-delay --retry-max-time -T --upload-file --limit-rate -z -y -Y -C --max-filesize --max-redirs -r --range -D --dump-header",
      );
  const files = wget
    ? set("-O --output-document -o --output-file -P --directory-prefix --post-file -a")
    : set("-o --output -T --upload-file -c --cookie-jar -D --dump-header");
  const psValued = set(
    "-outfile -method -body -headers -contenttype -timeoutsec -useragent -infile -maximumredirection -credential -websession -sessionvariable",
  );
  const urls: Word[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i],
      t = a.text,
      f = t.toLowerCase();
    if (a.data || a.block) continue;
    if (!a.quoted && t.startsWith("-")) {
      if (
        /^(--proxy|--socks|--resolve|--connect-to|--unix-socket|--abstract-unix-socket|--interface|-K$|--config|--doh-url|--dns-servers|--preproxy|--netrc|--execute)/.test(
          t,
        ) ||
        f === "-proxy" ||
        t === "-x" ||
        (wget && t === "-e")
      )
        return ask("It sends the request by another way than straight to the address (a proxy or a settings file).");
      if (/^(--url|-uri)$/.test(f)) {
        if (args[i + 1]) urls.push(args[++i]);
        continue;
      }
      if (/^--url=/.test(f)) {
        urls.push({ ...a, text: t.slice(6) });
        continue;
      }
      if (valued.has(t) || psValued.has(f)) {
        const v = args[++i];
        // (A file to send or to write to.)
        if (v && !v.data && !v.block && (files.has(t) || f === "-outfile" || f === "-infile")) {
          const bad = checkPath(v.text, "write", st);
          if (bad) return bad;
        } else if (v && /^(-d|--data|--data-binary|--data-urlencode|-F|--form|--json)$/.test(t) && /@/.test(v.text)) {
          const file = /@"?([^;"]+)/.exec(v.text)?.[1];
          const bad = file ? checkPath(file, "read", st) : null;
          if (bad) return bad;
        }
        continue;
      }
      const eq = /^--(output|output-document|directory-prefix)=(.+)$/.exec(t);
      if (eq) {
        const bad = checkPath(eq[2], "write", st);
        if (bad) return bad;
      }
      continue;
    }
    urls.push(a);
  }
  const far = urls.find((u) => !isLocalUrl(u.text));
  // (Attended: reading a page is fine; sending something to another computer is asked.)
  if (far && st.ctx.attended) {
    const sends = args.some((a, n) => {
      if (a.quoted || !a.text.startsWith("-")) return false;
      const t = a.text,
        f = t.toLowerCase(),
        value = (args[n + 1]?.text || t.split("=")[1] || "").toLowerCase();
      if (
        /^(-d|--data|--data-raw|--data-binary|--data-urlencode|--json|-F|--form|--form-string|-T|--upload-file|--post-data|--post-file|--body-data|--body-file)(=|$)/.test(
          t,
        ) ||
        /^-d./.test(t)
      )
        return true;
      if (/^(-X|--request|--method)(=|$)/.test(t) || f === "-method") return !/^(get|head|options)$/.test(value);
      return f === "-body" || f === "-infile" || f === "-form";
    });
    return sends ? ask(`It sends something to another computer: ${short(far.text, 60)}`) : OK;
  }
  if (far) return ask(`It reaches the network beyond this computer: ${short(far.text, 60)}`);
  if (!urls.length && args.length) return ask(`It isn't clear which address ${name} would reach.`);
  return OK;
}

/** bash, sh, cmd, powershell: what they're given to run is read as the command it is. */
function shell(name: string, args: Word[], seg: Seg | null, st: St): Verdict {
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
function own(file: Word | undefined, args: Word[], st: St): Verdict {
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
function killer(name: string, args: Word[], st: St): Verdict {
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

/** Whether a command ends programs it can't know it started: by their name (taskkill /IM, pkill, killall,
 *  Stop-Process -Name, wmic process … delete), every one of a group, or the system's own. Why, in plain words, or null.
 *  Only that is looked at, through wrappers and shells inside the command (cmd /c, powershell -Command, bash -c); a
 *  process id, given as a number or worked out when it runs (kill $!, Stop-Process -Id (…)), is fine. For a model on
 *  this computer it's refused in every mode, Bypass too (harness.ts): one such command once closed every window of
 *  the person's browser. */
export function endsOthers(command: string, shellKind: "bash" | "ps" | "cmd" = "bash", depth = 0): string | null {
  if (!command.trim() || depth > 6) return null;
  const segs = parse(command, shellKind, true);
  // (Not readable as a whole: its plain words are enough to tell.)
  if (typeof segs === "string")
    return /\b(pkill|killall)\b|\btaskkill\b[^\n|&;]*[\s/-](im|fi)\b|\bstop-process\b(?![^\n|;]*-id\b)/i.test(command)
      ? `${BYNAME}.`
      : null;
  const st: St = {
    ctx: { cwd: process.cwd(), roots: [], attended: true },
    cwd: process.cwd(),
    shell: shellKind,
    depth,
  };
  for (const seg of segs) {
    let words = seg.words;
    while (words[0] && !words[0].quoted && (KEYWORDS.has(words[0].text) || /^[A-Za-z_]\w*=/.test(words[0].raw)))
      words = words.slice(1);
    // (What only passes its words on to the program after it: sudo, env, nohup, timeout 5 …)
    while (
      words[0] &&
      set(
        "sudo doas gsudo runas nohup exec command nice setsid env cross-env timeout winpty call start-process saps",
      ).has(programOf(words[0]).name)
    ) {
      words = words.slice(1);
      while (
        words[0] &&
        !words[0].quoted &&
        (/^-/.test(words[0].text) ||
          /^\/\/?[a-z]+$/i.test(words[0].text) ||
          /^\d+$/.test(words[0].text) ||
          /^[A-Za-z_]\w*=/.test(words[0].raw))
      )
        words = words.slice(1);
    }
    if (!words.length) continue;
    const { name } = programOf(words[0]),
      args = words.slice(1),
      lowered = args.map((a) => a.text.toLowerCase().replace(/^\/\//, "/"));
    // What's run inside it ($(…), a PowerShell block, a shell's command): looked at as the command it is.
    for (const w of words) {
      for (const sub of w.subs || []) {
        const v = endsOthers(sub, shellKind === "cmd" ? "bash" : shellKind, depth + 1);
        if (v) return v;
      }
      if (w.block) {
        const v = endsOthers(w.text, "ps", depth + 1);
        if (v) return v;
      }
    }
    if (set("bash sh zsh dash cmd powershell pwsh").has(name)) {
      const at =
        name === "cmd"
          ? lowered.findIndex((t) => t === "/c" || t === "/k")
          : lowered.findIndex(
              (t) =>
                /^-(c|co|com|comm|comma|comman|command)$/.test(t) ||
                (name !== "powershell" && name !== "pwsh" && /^-[a-z]*c[a-z]*$/.test(t)),
            );
      const rest =
        at >= 0
          ? args.slice(at + 1)
          : name === "powershell" || name === "pwsh"
            ? args.filter((a, n) => n >= lowered.findIndex((t) => !t.startsWith("-")))
            : [];
      const text = rest.length === 1 ? rest[0].text : rest.map((r) => r.raw).join(" ");
      const v = text
        ? endsOthers(text, name === "cmd" ? "cmd" : name === "powershell" || name === "pwsh" ? "ps" : "bash", depth + 1)
        : null;
      if (v) return v;
      continue;
    }
    if (name === "pkill" || name === "killall") return `${BYNAME} (${name}).`;
    if (
      name === "wmic" &&
      lowered.includes("process") &&
      lowered.some((t) => t === "delete" || t === "terminate") &&
      !args.some((a) => /processid\s*=\s*\d+/i.test(a.text))
    )
      return `${BYNAME} (wmic).`;
    if (name === "kill" || name === "taskkill" || name === "stop-process" || name === "spps") {
      // (A number worked out from a program's name is the name all the same: kill $(pgrep node).)
      if (args.some((a) => (a.subs || []).some((s) => /\b(pgrep|pidof|get-process|gps|tasklist|ps)\b/i.test(s))))
        return `${BYNAME}.`;
      // (Stop-Process -Id (…): the id worked out when it runs, by port say.)
      if ((name === "stop-process" || name === "spps") && lowered.includes("-id")) continue;
      const v = killer(name, args, st);
      if ("ask" in v) return v.ask.endsWith(".") ? v.ask : `${v.ask}.`;
    }
    // (Ending through a program's own handle: Get-Process msedge | ForEach-Object { $_.Kill() }.)
    if (shellKind === "ps" && args.some((a) => a.block && /\.kill\s*\(/i.test(a.text))) return `${BYNAME}.`;
  }
  return null;
}

function docker(args: Word[], st: St): Verdict {
  const words = positionals(
      args,
      set("-f --file -p --project-name --context -H --host --env-file --project-directory"),
    ),
    sub = lower(words[0]),
    second = lower(words[1]);
  if (args.some((a) => /^(-H|--host|--context)$/.test(a.text))) return ask("It talks to Docker on another computer.");
  if (
    set("push login logout").has(sub) ||
    (sub === "compose" && set("push").has(second)) ||
    (sub === "buildx" && args.some((a) => a.text === "--push"))
  )
    return ask(`It publishes to or signs in at a server (docker ${sub}).`);
  if (sub === "run" || sub === "create" || (sub === "compose" && second === "run")) {
    if (
      args.some(
        (a) =>
          /^(-v|--volume|--mount|--privileged|--cap-add|--device|--pid|--network=host|--net=host|--userns|--security-opt)/.test(
            a.text,
          ) || /^--(network|net)$/.test(a.text),
      )
    )
      return ask("It gives a container this computer's own files or network.");
    return OK;
  }
  if (
    set(
      "ps images logs build compose stop start restart rm rmi inspect version info pull exec top stats port network volume container image system buildx tag",
    ).has(sub) ||
    !sub
  )
    return sub === "system" || (sub === "volume" && second === "prune")
      ? ask("It clears away Docker's data for every project.")
      : checkArgs(args, "write", st) || OK;
  return ask(`"docker ${sub}" isn't a Docker command this mode knows, so it asks first.`);
}

/** The other programs of the project's own kind (node, python, cargo, make…): a few of their commands reach further. */
function runner(name: string, args: Word[], st: St): Verdict {
  const words = positionals(args),
    sub = lower(words[0]),
    second = lower(words[1]),
    skip = new Set<number>();
  const no = (what: string) =>
    ask(`${what} (${name} ${sub}${second && !second.startsWith(".") ? ` ${short(second, 30)}` : ""}).`);
  if (name === "npm" || name === "pnpm" || name === "yarn" || name === "bun") {
    if (name !== "bun" || !args.some((a) => /^(-e|--eval|-p|--print)$/.test(a.text)))
      return packageManager(name, args, st);
  }
  if (name === "npx" || name === "bunx" || name === "pnpx" || name === "uvx") return runPackage(name, args, st);
  // Code given on the line (node -e "…"): the project's own language, as its scripts are. Not read here.
  const code =
    name === "php"
      ? /^-r$/
      : name === "python" || name === "python3" || name === "py"
        ? /^-c$/
        : /^(-e|--eval|-p|--print|-pe)$/;
  args.forEach((a, n) => {
    if (!a.quoted && code.test(a.text)) skip.add(n + 1);
  });
  if (name === "deno" && sub === "eval")
    args.forEach((_a, n) => {
      if (n > args.indexOf(words[0])) skip.add(n);
    });
  if ((name === "python" || name === "python3" || name === "py") && args.some((a) => a.text === "-m")) {
    const at = args.findIndex((a) => a.text === "-m"),
      mod = lower(args[at + 1]);
    if (mod === "pip") return runner("pip", args.slice(at + 2), st);
    if (mod === "webbrowser") return ask(`${WINDOW}.`);
    skip.add(at + 1);
  }
  if (name === "pip" || name === "pip3") {
    if (sub === "config") return no("It changes pip's settings for the whole computer");
    if (args.some((a) => /^--(index-url|extra-index-url|trusted-host|break-system-packages)\b|^-i$/.test(a.text)))
      return ask("It points pip at another server, or installs over the computer's own Python.");
  }
  if (name === "cargo" && set("publish login logout yank owner install uninstall").has(sub))
    return no("It publishes, signs in, or installs for the whole computer");
  if (name === "go" && (sub === "install" || (sub === "env" && args.some((a) => a.text === "-w"))))
    return no("It installs or sets something for the whole computer");
  if (
    name === "dotnet" &&
    ((sub === "nuget" && second === "push") ||
      sub === "workload" ||
      sub === "dev-certs" ||
      (sub === "tool" && args.some((a) => /^(-g|--global)$/.test(a.text))))
  )
    return no("It publishes, or changes the computer itself");
  if (
    name === "uv" &&
    (set("publish self").has(sub) ||
      (sub === "tool" && second !== "run" && second !== "list") ||
      (sub === "python" && set("install uninstall").has(second)))
  )
    return no("It publishes, or installs for the whole computer");
  if (name === "uv" && sub === "pip") return runner("pip", args.slice(args.indexOf(words[0]) + 1), st);
  if (name === "poetry" && set("publish self config").has(sub))
    return no("It publishes, or changes the computer's own setup");
  if (name === "gem" && set("install uninstall update push signin signout owner yank").has(sub))
    return no("It publishes, or installs for the whole computer");
  if (
    name === "deno" &&
    (set("publish upgrade deploy uninstall").has(sub) ||
      (sub === "install" && args.some((a) => /^(-g|--global)$/.test(a.text))))
  )
    return no("It publishes, or installs for the whole computer");
  if (name === "composer" && (set("global self-update").has(sub) || args.some((a) => /^(-g|--global)$/.test(a.text))))
    return no("It installs or sets something for the whole computer");
  if (name === "playwright" && sub === "install-deps") return no("It installs system packages");
  if (set("make ninja gradle gradlew mvn mvnw rake turbo nx").has(name)) {
    const target = words.find(
      (w) => PUBLISHES.test(w.text) || (set("make ninja").has(name) && /^(un)?install$/.test(w.text)),
    );
    if (target)
      return ask(
        `By its name, the target "${short(target.text, 30)}" publishes, deploys or installs for the whole computer.`,
      );
  }
  if (name === "cmake" && args.some((a) => a.text === "--install"))
    return ask("It installs for the whole computer (cmake --install).");
  if (
    set("prisma drizzle-kit sequelize knex typeorm alembic").has(name) &&
    PUBLISHES.test(words.map((w) => w.text).join(" "))
  )
    return ask(`By its name, this ${name} command changes a live database.`);
  if (name === "sqlite3" || name === "tar" || name === "unzip" || name === "zip" || name === "7z")
    return checkArgs(args, "write", st) || OK;
  return checkArgs(args, "write", st, { skip }) || OK;
}

// ---- Plan mode: only what reads ---------------------------------------------------------------------------------------
// A plan is made by looking: listing, reading and searching files, and git's own looks. What would change something
// (files, the repository, the computer), run the project's tools, start or end programs, or reach the network, waits
// for the plan's approval; and so does what can't be read with certainty. Paths are checked as in "Edit
// automatically": reading goes anywhere but the files kept from the model and where keys are kept.

/** Refusals in plan mode, by what they are (planRefusal words them for the model). */
const changes = (what: string): Verdict => ask(`CHANGES: ${what}`);
const unsure = (what: string): Verdict => ask(`UNSURE: ${what}`);
/** Programs that only show something about this computer or the shell, besides READ, TEXT and NOOP. */
const LOOKS = set(
  "get-ciminstance gcim get-wmiobject gwmi get-psdrive get-volume get-item get-acl get-alias get-variable get-module get-host get-culture get-timezone systeminfo ver",
);
/** What a project's tool may be asked in plan mode: its version or help, and the package managers' local lists. */
const ASKS_ONLY = /^(--version|-v|-V|version|--help|-h|help)$/;

/** Plan mode: why a program isn't a look (null: it only reads, and goes on to have its paths checked). */
function notALook(name: string, dir: boolean, args: Word[], st: St): Verdict | null {
  const has = (re: RegExp) => args.some((a) => !a.quoted && re.test(a.text));
  if (dir) return unsure(`it runs a program or script by its path (${short(name, 40)}), which can do anything`);
  if (
    set(
      "nohup command exec winpty nice stdbuf call builtin setsid env cross-env cross-env-shell dotenv timeout xargs",
    ).has(name)
  )
    return null; // (judged as what they pass on)
  if (set("bash sh zsh dash cmd powershell pwsh").has(name)) return null; // (judged as the commands they're given; a script is refused in own())
  if (name === "git") return gitLooks(args);
  if (NOOP.has(name) || TEXT.has(name) || LOOKS.has(name)) return null;
  if (name === "find" && st.shell !== "cmd")
    return has(/^-(delete|fprint0?|fprintf|fls)$/) ? changes("find -delete or -fprint changes files") : null; // (-exec: judged as what it runs)
  if (set("grep egrep fgrep rg ag ack findstr select-string").has(name) || (name === "sls" && st.shell === "ps"))
    return null;
  if (name === "sed")
    return args.some(
      (a) => !a.quoted && /^(-[a-zA-Z]*i|--in-place)/.test(a.text) && !/^-(e|n|E|r|s|z|u)+$/.test(a.text),
    )
      ? changes("sed -i changes the file in place")
      : null;
  if (name === "awk" || name === "gawk") return has(/^-i$|^--include$/) ? unsure("awk -i loads a program") : null;
  if (name === "sort" || name === "uniq")
    return has(/^(-o|--output)(=|$)/) ? changes(`${name} -o writes a file`) : null;
  if (name === "tee" || name === "tee-object") return changes(`${name} writes a file`);
  if (name === "wmic")
    return lower(args[0]) === "process" && has(/^get$/i) && !has(/^(call|delete|create|set)$/i)
      ? null
      : unsure("wmic can change the computer");
  if (READ.has(name)) return null;
  // The project's tools: only their version, help, or what's installed.
  if (RUN.has(name)) {
    const words = positionals(args);
    if (args.length === 1 && ASKS_ONLY.test(args[0].text)) return null;
    if (
      set("npm pnpm yarn bun").has(name) &&
      set("ls list ll la why explain -v --version").has(lower(words[0])) &&
      !has(/^(-g|--global)$/)
    )
      return null;
    if ((name === "pip" || name === "pip3") && set("list show freeze").has(lower(words[0]))) return null;
    if (name === "cargo" && set("tree metadata --version").has(lower(words[0]))) return null;
    return changes(
      `${name} runs the project's tools (a build, a test, an install or a script), which can change things`,
    );
  }
  if (WRITE.has(name)) return changes(`${name} ${DELETES.has(name) ? "deletes" : "changes or makes"} files`);
  if (set("curl wget invoke-webrequest iwr invoke-restmethod irm ping").has(name) || ASKED.get(name) === NET)
    return changes(`${name} reaches the network`);
  if (set("start start-process saps").has(name) || ASKED.get(name) === WINDOW)
    return changes(`${name} starts a program or opens a window`);
  if (set("kill taskkill stop-process spps pkill killall").has(name)) return changes(`${name} ends programs`);
  if (name === "docker" || name === "docker-compose") return changes("docker starts, changes or reaches containers");
  if (name === "set" || name === "export" || name === "setlocal")
    return args.length ? null : unsure("it shows every setting of the environment, which can hold keys");
  const why = ASKED.get(name);
  if (why) return changes(`${name}: ${why.charAt(0).toLowerCase()}${why.slice(1)}`);
  return unsure(`"${short(name, 40)}" isn't a program known to only read`);
}

/** Plan mode: git's looks (status, log, diff, show, blame, branch and tag lists…). Null: it only reads. */
function gitLooks(args: Word[]): Verdict | null {
  let i = 0;
  for (; i < args.length; i++) {
    const t = args[i].text;
    if (!t.startsWith("-") || args[i].quoted) break;
    if (t === "-c" || t === "-C" || t === "--git-dir" || t === "--work-tree" || t === "--namespace") i++;
  }
  const sub = lower(args[i]),
    rest = args.slice(i + 1),
    words = positionals(rest),
    first = lower(words[0]);
  const has = (re: RegExp) => rest.some((a) => !a.quoted && re.test(a.text));
  if (!sub) return null;
  const no = changes(`git ${sub} changes the repository or the work in it`);
  if (GIT_NET.has(sub)) return changes(`git ${sub} reaches a server`);
  if (sub === "reflog") return !first || first === "show" || !set("expire delete").has(first) ? null : no;
  if (sub === "help") return has(/^(-w|--web|-m|--man|-i|--info)$/) ? changes("git help opens a window") : null;
  if (GIT_READ.has(sub)) return has(/^--output(=|$)/) ? changes(`git ${sub} --output writes a file`) : null;
  if (sub === "branch")
    return has(
      /^(-[a-zA-Z]*[dDmMcCfu]|--delete|--move|--copy|--force|--set-upstream-to|--unset-upstream|--edit-description|--track|--no-track)/,
    ) ||
      (words.length && !has(/^(-l|--list|--contains|--no-contains|--merged|--no-merged|--points-at)$/))
      ? no
      : null;
  if (sub === "tag")
    return has(/^(-[a-zA-Z]*[dfasmFu]|--delete|--force|--annotate|--sign|--message|--file)/) ||
      (words.length && !has(/^(-l|--list|--contains|--no-contains|--merged|--no-merged|--points-at)$/))
      ? no
      : null;
  if (sub === "remote") return !first || first === "-v" || first === "--verbose" || first === "get-url" ? null : no;
  if (sub === "stash") return first === "list" || first === "show" ? null : no;
  if (sub === "config")
    return has(/^(--get|--get-all|--get-regexp|--list|-l|--show-origin|--show-scope)$/) ||
      first === "get" ||
      first === "list"
      ? has(/^(--add|--unset|--unset-all|--replace-all|--edit|-e|--rename-section|--remove-section)$/)
        ? no
        : null
      : no;
  if (sub === "worktree") return first === "list" ? null : no;
  if (sub === "submodule") return !first || first === "status" || first === "summary" ? null : no;
  if (sub === "notes") return first === "list" || first === "show" ? null : no;
  if (sub === "symbolic-ref") return words.length <= 1 && !has(/^(-d|--delete)$/) ? null : no;
  if (sub === "stripspace" || sub === "check-ref-format" || sub === "hash-object") return has(/^-w$/) ? no : null;
  return GIT_WRITE.has(sub) ? no : unsure(`"git ${sub}" isn't known to only read`);
}

/** One program with what it's given. `seg`: the part of the command it is (null when it came out of a wrapper). */
function program(first: Word, args: Word[], st: St, seg: Seg | null): Verdict {
  const { name, dir } = programOf(first);
  if (!name) return OK;
  // (Plan mode: a program that isn't a pure reader is refused here; a reader goes on to have its paths checked below.)
  if (st.ctx.readOnly) {
    const no = notALook(name, dir, args, st);
    if (no) return no;
  } else if (st.ctx.trusted?.includes(name)) return checkArgs(args, "write", st) || OK;
  const deeper = { ...st, depth: st.depth + 1 };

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

  if (name === "git") return git(args, st);
  if (set("bash sh zsh dash cmd powershell pwsh").has(name)) return shell(name, args, seg, st);
  if (name === "source" || name === ".") return own(args[0], args.slice(1), st);
  if (
    name === "curl" ||
    name === "wget" ||
    name === "invoke-webrequest" ||
    name === "iwr" ||
    name === "invoke-restmethod" ||
    name === "irm"
  )
    return fetcher(name, args, st);
  if (st.ctx.attended && set("ping nslookup dig tracert traceroute test-netconnection tnc").has(name)) return OK;
  if (st.ctx.attended && name === "gh") return github(args);
  if (name === "ping")
    return args.some((a) => !isFlag(a) && !/^\d+$/.test(a.text) && !isLocalUrl(a.text)) ? ask(`${NET} (ping).`) : OK;
  if (name === "kill" || name === "taskkill" || name === "stop-process" || name === "spps")
    return killer(name, args, st);
  if (name === "docker" || name === "docker-compose")
    return docker(
      name === "docker-compose" ? [{ text: "compose", raw: "compose", quoted: false, vars: [] }, ...args] : args,
      st,
    );
  // Looking up running programs (which one holds a port, what a process id is): reading only, on this computer.
  if (name === "get-ciminstance" || name === "gcim" || name === "get-wmiobject" || name === "gwmi") {
    const lowered = args.map((a) => a.text.toLowerCase());
    if (lowered.some((t) => /^-(computername|cn|cimsession|namespace|credential|query)$/.test(t)))
      return ask("It asks another computer, or in a way that can't be checked (Get-CimInstance).");
    const cls =
      positionals(args, set("-filter -property -classname -class"))[0] ||
      args[lowered.findIndex((t) => t === "-classname" || t === "-class") + 1];
    return cls &&
      /^(win32_process|cim_process|win32_operatingsystem|win32_processor|win32_logicaldisk)$/i.test(cls.text)
      ? OK
      : ask("It asks Windows about more than its running programs (Get-CimInstance).");
  }
  if (
    name === "wmic" &&
    lower(args[0]) === "process" &&
    args.some((a) => a.text.toLowerCase() === "get") &&
    !args.some((a) => /^(call|delete|create|set)$/i.test(a.text) || /^\/(node|user|password)/i.test(a.text))
  )
    return OK;
  if (name === "sc" || (name === "sls" && st.shell !== "ps"))
    return ask(`${name === "sc" ? SYSTEM : DEPLOY} (${name}).`);
  const why = ASKED.get(name);
  if (why) return ask(`${why} (${name}).`);
  if (name === "set" || name === "export" || name === "setlocal") {
    if (!args.length) return ask("It would show every setting of this computer's environment, which can hold keys.");
    if (args.some((a) => /^(path|pathext|comspec)=/i.test(a.text)))
      return ask("It changes where programs are looked for (PATH).");
    return OK;
  }
  if (
    name === "cd" ||
    name === "chdir" ||
    name === "pushd" ||
    name === "set-location" ||
    name === "sl" ||
    name === "push-location" ||
    name === "popd" ||
    name === "pop-location"
  )
    return OK; // (judged where the folder is kept track of)
  if (NOOP.has(name)) return OK;
  if (TEXT.has(name)) {
    for (const a of args)
      if (a.block) {
        const v = block(a, st);
        if (v) return v;
      }
    return OK;
  }

  if (name === "find" && st.shell !== "cmd" && !args.some((a) => /^\/[a-zA-Z]$/.test(a.text) && !a.quoted)) {
    const at = args.findIndex((a) => (!a.quoted ? /^(-|\(|!)/.test(a.text) : a.text === "(" || a.text === "!")),
      paths = at < 0 ? args : args.slice(0, at),
      tests = at < 0 ? [] : args.slice(at);
    const changes = tests.some((a) => /^-(delete|exec|execdir|ok|okdir|fprint0?|fprintf|fls)$/.test(a.text));
    const bad = checkArgs(paths, changes ? "write" : "read", st);
    if (bad) return bad;
    if (
      tests.some((a) => a.text === "-delete") &&
      !tests.some((a) => /^-(i?name|i?path|i?regex|type|newer|mtime|size|empty)$/.test(a.text)) &&
      (!paths.length || paths.some((p) => path.relative(path.resolve(st.ctx.cwd), toPath(p.text, st) || "") === ""))
    )
      return ask("It would delete everything in its copy of the project.");
    for (let i = 0; i < tests.length; i++) {
      if (/^-(fprint0?|fprintf|fls)$/.test(tests[i].text) && tests[i + 1]) {
        const v = checkPath(tests[i + 1].text, "write", st);
        if (v) return v;
      }
      if (/^-(exec|execdir|ok|okdir)$/.test(tests[i].text)) {
        const end = tests.findIndex((a, n) => n > i && (a.text === ";" || a.text === "+"));
        const v = judgeWords(tests.slice(i + 1, end < 0 ? undefined : end), deeper);
        if ("ask" in v) return v;
        if (end < 0) break;
        i = end;
      }
    }
    return OK;
  }
  if (set("grep egrep fgrep rg ag ack findstr select-string sls").has(name)) {
    const valued = set(
      "-e -f -A -B -C -m --regexp --file --include --exclude --exclude-dir -g --glob -t -T --type --type-not -r --replace --max-count --context --after-context --before-context -d --max-depth -j --threads --color --colors --sort --sortr -pattern -context -include -exclude -encoding -M --max-columns",
    );
    const skip = new Set<number>();
    let pattern =
      args.some((a) => /^(-e|-f|--regexp|--file|-pattern)$/i.test(a.text) || /^--(regexp|file)=/.test(a.text)) ||
      (name === "findstr" && args.some((a) => /^\/\/?c:/i.test(a.text)));
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (!a.quoted && a.text.startsWith("-")) {
        if ((valued.has(a.text) || valued.has(a.text.toLowerCase())) && !(a.text === "-r" && name !== "rg")) {
          if (!/^(-f|--file|-path|-literalpath)$/i.test(a.text)) skip.add(i + 1);
          i++;
        }
        continue;
      }
      if (name === "findstr" && !a.quoted && /^\/\/?[a-zA-Z]/.test(a.text)) continue;
      if (!pattern) {
        pattern = true;
        skip.add(i);
      }
    }
    return checkArgs(args, "read", st, { skip, slash: name === "findstr" }) || OK;
  }
  if (name === "sed" || name === "awk" || name === "gawk") {
    const skip = new Set<number>(),
      valued = name === "sed" ? /^(-e|--expression)$/ : /^(-v|-F|--assign|--field-separator)$/;
    let script = "",
      has = false;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (!a.quoted && a.text.startsWith("-")) {
        if (valued.test(a.text)) {
          if (name === "sed") {
            script += `\n${args[i + 1]?.text || ""}`;
            has = true;
          }
          skip.add(++i);
        } else if (/^(-f|--file)$/.test(a.text)) {
          has = true;
          i++;
        }
        continue;
      }
      if (!has) {
        has = true;
        script += `\n${a.text}`;
        skip.add(i);
      }
    }
    if (
      name === "sed" &&
      (/(^|[\n;{}])\s*(\d+|\$|\/[^/\n]*\/)?(,(\d+|\$|\/[^/\n]*\/))?\s*[ewWrR]\s/.test(script) ||
        /s([^\w\s]).*\1.*\1[gpiImM\d]*[ew]/.test(script))
    )
      return ask("Its sed script runs a command or writes a file by itself, which can't be checked.");
    if (name !== "sed" && /system\s*\(|\|&?\s*getline|\|\s*"|"\s*\||print[^;}\n]*>>?\s*["/\w]|\bENVIRON\b/.test(script))
      return ask("Its awk program runs a command or writes a file by itself, which can't be checked.");
    const inPlace =
      name === "sed" &&
      args.some((a) => !a.quoted && /^(-[a-zA-Z]*i|--in-place)/.test(a.text) && !/^-(e|n|E|r|s|z|u)+$/.test(a.text));
    return checkArgs(args, inPlace ? "write" : "read", st, { skip }) || OK;
  }
  if (name === "sort" || name === "uniq") {
    const out = args.findIndex((a) => a.text === "-o" || a.text === "--output");
    if (out >= 0 && args[out + 1]) {
      const v = checkPath(args[out + 1].text, "write", st);
      if (v) return v;
    }
  }
  if (name === "tee" || name === "tee-object") return checkArgs(args, "write", st) || OK;

  if (READ.has(name))
    return (
      checkArgs(args, "read", st, {
        slash: (SLASH.has(name) && st.shell !== "bash") || name === "findstr" || name === "tasklist",
      }) || OK
    );
  if (WRITE.has(name)) {
    const slash = SLASH.has(name);
    if (DELETES.has(name)) {
      const v = checkDeletes(
        args.filter((a) => !(slash && !a.quoted && /^\/\/?[a-zA-Z]{1,3}$/.test(a.text) && st.shell !== "bash")),
        st,
      );
      if (v) return v;
    }
    // (Copying: from anywhere in the chat's folders, to the copy.)
    if (COPIES.has(name) && positionals(args).length >= 2)
      return (
        checkArgs(args, "read", st, {
          slash,
          last: "write",
          skip: skipValues(args, set("-value -filter -include -exclude")),
        }) || OK
      );
    return (
      checkArgs(args, "write", st, {
        slash,
        skip: skipValues(args, set("-value -filter -include -exclude -itemtype -type -encoding -name -newname")),
      }) || OK
    );
  }
  if (RUN.has(name)) {
    if (DELETES.has(name)) {
      const v = checkDeletes(args, st);
      if (v) return v;
    }
    return runner(name, args, st);
  }
  // A program of the project itself, named by where it is (./build.sh, node_modules/.bin/x): its own tool.
  if (dir) return own(first, args, st);
  // (Through npx: a package's program, fetched for the project.)
  if (st.loose) return checkArgs(args, "write", st) || OK;
  return ask(
    `"${short(name, 40)}" isn't a program this mode knows, so it asks first.`,
    /^[\w.@+-]+$/.test(name) ? name : undefined,
  );
}
/** The places in `args` right after one of these switches (their values are text, not paths). */
function skipValues(args: Word[], flags: Set<string>): Set<number> {
  const skip = new Set<number>();
  args.forEach((a, n) => {
    if (!a.quoted && flags.has(a.text.toLowerCase())) skip.add(n + 1);
  });
  return skip;
}

/** Words that came out of a wrapper (env X=1 npm test; find -exec …): the program they are. */
function judgeWords(words: Word[], st: St): Verdict {
  if (!words.length) return OK;
  if (st.depth > 6) return ask("It wraps commands in commands too deeply to check.");
  return part({ words, redirects: [], before: "" }, st).v;
}

/** (Attended.) Whether a program may be given a value that's only known when it runs ($NAME, $(…)): what only reads,
 *  writes text, or is the project's own tool. What passes its words on to another program is judged as that one. */
const PASSES = set(
  "nohup command exec winpty nice stdbuf call builtin setsid env cross-env cross-env-shell dotenv timeout xargs bash sh zsh dash cmd powershell pwsh",
);
const SEARCHES = set("grep egrep fgrep rg ag ack findstr select-string sls find awk gawk");
const FILERS = set("rimraf shx cpx ncp tar unzip zip gzip gunzip 7z mkdirp sqlite3 kill-port");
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

/** Variables whose values don't matter here. */
const HARMLESS = {
  bash: set("? ! $ # 0 PWD _"),
  ps: set("? null true false LASTEXITCODE PWD pwd $ ^"),
  cmd: set("errorlevel cd ERRORLEVEL CD"),
};

/** One part of a command (what stands between && ; |). `cd`: the folder it goes to, when it is a change of folder. */
function part(seg: Seg, st: St): { v: Verdict; cd?: string | null } {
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

/** A whole command line, in one shell's way of writing. Keeps track of the folder it is in (cd), so what comes after
 *  a change of folder is placed where it would really run; where that isn't certain (cd x; … runs on even when the
 *  cd failed), every folder it could be in has to pass. */
function judgeText(src: string, st: St): Verdict {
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

/** A shell command, as the Bash tool ("bash") or the PowerShell tool ("ps") would run it. `start`: the folder it starts
 *  in, when that isn't the chat's own (own/terminals.ts). */
export function judgeCommand(command: string, shellKind: "bash" | "ps", ctx: PolicyCtx, start = ctx.cwd): Verdict {
  if (!command.trim()) return OK;
  return judgeText(command, { ctx, cwd: path.resolve(start), shell: shellKind, depth: 0 });
}

/** Plan mode: whether a command (the Bash or PowerShell tool) only reads, so it may run while the plan is made. Null:
 *  it may; else the words that refuse it, for the model. What the policy can't tell is refused too, never asked: the
 *  plan is the place to ask for it. */
export function judgeLook(tool: string, input: any, ctx: PolicyCtx): string | null {
  const i = input && typeof input === "object" ? input : {};
  const v =
    typeof i.command === "string"
      ? judgeCommand(i.command, tool === "PowerShell" ? "ps" : "bash", {
          ...ctx,
          attended: true,
          readOnly: true,
          trusted: [],
        })
      : unsure("the command can't be read");
  if ("allow" in v) return null;
  const why = v.ask.replace(/^(CHANGES|UNSURE): /, "").replace(/\.$/, "");
  // (Unmarked: the paths' own checks, the same in every mode: what's kept from the model, where keys are kept.)
  const head = v.ask.startsWith("CHANGES: ")
    ? "this command changes things"
    : v.ask.startsWith("UNSURE: ")
      ? "this command can't be checked to only read"
      : "this command reaches what's guarded";
  return `Not in Plan mode: ${head} (${why.charAt(0).toLowerCase()}${why.slice(1)}). It can run once the plan is approved: put it in the plan. While planning, only commands that read run (ls/dir, cat/Get-Content, rg/grep/Select-String, Get-ChildItem, git status/log/diff/show).`;
}

/** The harness's tools that touch nothing outside the conversation. */
const HARMLESS_TOOLS = set(
  "Task Agent TodoWrite TaskStop TaskOutput BashOutput KillShell KillBash AskUserQuestion ExitPlanMode Skill ToolSearch",
);

/** Whether a tool call may go ahead unasked: in "Keep going", or (`ctx.attended`) in "Edit automatically". */
export function judge(tool: string, input: any, ctx: PolicyCtx): Verdict {
  const i = input && typeof input === "object" ? input : {},
    st: St = { ctx, cwd: path.resolve(ctx.cwd), shell: "bash", depth: 0 };
  if (tool === "Bash" || tool === "PowerShell")
    return typeof i.command === "string"
      ? judgeCommand(i.command, tool === "PowerShell" ? "ps" : "bash", ctx)
      : ask("It runs a command that can't be read.");
  const file = i.file_path ?? i.notebook_path ?? i.path;
  if (tool === "Read" || tool === "Glob" || tool === "Grep" || tool === "LS" || tool === "NotebookRead") {
    if (file !== undefined && typeof file !== "string") return ask("It reads something that can't be placed.");
    const bad = file ? checkPath(file, "read", st) : null;
    if (bad) return bad;
    // (A pattern can name a place by itself: "C:/Users/**", "../**".)
    if (
      tool === "Glob" &&
      typeof i.pattern === "string" &&
      (path.isAbsolute(i.pattern) || /(^|[\\/])\.\.([\\/]|$)/.test(i.pattern) || i.pattern.startsWith("~"))
    ) {
      const fixed =
        i.pattern
          .split(/[\\/]/)
          .filter((s: string, n: number, all: string[]) => !all.slice(0, n + 1).some((x) => /[*?[{]/.test(x)))
          .join("/") || ".";
      return (
        checkPath(i.pattern.startsWith("/") && !fixed.startsWith("/") ? `/${fixed}` : fixed, "read", {
          ...st,
          cwd: file ? toPath(file, st) || st.cwd : st.cwd,
        }) || OK
      );
    }
    return OK;
  }
  if (tool === "Edit" || tool === "Write" || tool === "MultiEdit" || tool === "NotebookEdit") {
    if (typeof file !== "string" || !file) return ask("It changes a file that isn't named.");
    const bad = checkPath(file, "write", st);
    // (Attended: the harness changes files in the chat's folders by itself. One it asks about there is one it guards:
    // git's own files, the editor's and its own settings, a shell's start-up file.)
    if (!bad && ctx.attended && !inside(ctx.temp || os.tmpdir(), toPath(file, st) || ""))
      return ask("It changes a file that's guarded: settings of git, the editor or the harness itself.");
    return bad || OK;
  }
  if (ctx.attended && (tool === "WebFetch" || tool === "WebSearch")) return OK;
  if (tool === "WebFetch")
    return typeof i.url === "string" && isLocalUrl(i.url)
      ? OK
      : ask(`It reads a page on the internet: ${short(String(i.url || "?"), 60)}`);
  if (tool === "WebSearch") return ask("It searches the web.");
  if (HARMLESS_TOOLS.has(tool) || tool.startsWith("mcp__archmarshal__")) return OK;
  if (tool.startsWith("mcp__")) return ask(`It uses a tool of another server (${short(tool.slice(5), 50)}).`);
  return ask(`It uses a tool this mode doesn't know (${short(tool, 40)}).`);
}
