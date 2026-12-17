// Code mode's steps, the parts that are not drawn: what changed between two texts line by line, a command's output
// made readable, and small words (a file's name, how long something took).
import { formatNumber } from "../i18n/format";

/** A line of a change: kept, added or removed; or `skip`, a stretch of kept lines left out (`count` of them). */
export type DiffRow = { kind: "same" | "add" | "del"; text: string } | { kind: "skip"; count: number };
type Line = Extract<DiffRow, { text: string }>;

/** Above this many cells the table of the longest common run isn't made (two texts of thousands of lines that share
 *  neither start nor end): the old lines are shown as removed and the new as added. */
const MOST_CELLS = 4_000_000;

/** What turned `before` into `after`, line by line: the longest run of lines both have stays, the rest is removed or
 *  added. Removed lines come before the added ones of the same place. */
export function diffLines(before: string, after: string): Line[] {
  const a = before === "" ? [] : before.replace(/\r\n?/g, "\n").split("\n"),
    b = after === "" ? [] : after.replace(/\r\n?/g, "\n").split("\n");
  let start = 0,
    endA = a.length,
    endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const out: Line[] = a.slice(0, start).map((text) => ({ kind: "same", text }));
  const n = endA - start,
    m = endB - start;
  if (n * m > MOST_CELLS || !n || !m) {
    for (let i = start; i < endA; i++) out.push({ kind: "del", text: a[i] });
    for (let j = start; j < endB; j++) out.push({ kind: "add", text: b[j] });
  } else {
    // len[i][j]: how many lines the rest of a (from i) and the rest of b (from j) have in common, in order.
    const w = m + 1,
      len = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        len[i * w + j] =
          a[start + i] === b[start + j]
            ? len[(i + 1) * w + j + 1] + 1
            : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
    let i = 0,
      j = 0;
    while (i < n && j < m) {
      if (a[start + i] === b[start + j]) {
        out.push({ kind: "same", text: a[start + i] });
        i++;
        j++;
      } else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) out.push({ kind: "del", text: a[start + i++] });
      else out.push({ kind: "add", text: b[start + j++] });
    }
    while (i < n) out.push({ kind: "del", text: a[start + i++] });
    while (j < m) out.push({ kind: "add", text: b[start + j++] });
  }
  for (let i = endA; i < a.length; i++) out.push({ kind: "same", text: a[i] });
  return out;
}

/** The change with only `around` kept lines on each side of what changed; longer stretches become one `skip` row. */
export function foldSame(lines: Line[], around = 3): DiffRow[] {
  const keep = new Uint8Array(lines.length);
  lines.forEach((l, i) => {
    if (l.kind !== "same")
      for (let k = Math.max(0, i - around); k <= Math.min(lines.length - 1, i + around); k++) keep[k] = 1;
  });
  const out: DiffRow[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (keep[i]) {
      out.push(lines[i]);
      continue;
    }
    let to = i;
    while (to < lines.length && !keep[to]) to++;
    // (A single left-out line is shown: the row saying so would take its place anyway.)
    if (to - i === 1) out.push(lines[i]);
    else out.push({ kind: "skip", count: to - i });
    i = to - 1;
  }
  return out;
}

// What a terminal is told besides text: colours and cursor moves (ESC [ … letter), titles (ESC ] … BEL), other escapes.
const ANSI =
  /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]|[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
/** A command's output as text to read: without the terminal's colour codes, and each line as it stood last (a
 *  progress bar that redrew itself over and over is its last drawing). */
export function cleanOutput(text: string) {
  return text
    .replace(/\r\n/g, "\n")
    .replace(ANSI, "")
    .split("\n")
    .map((l) => (l.includes("\r") ? l.split("\r").filter(Boolean).pop() || "" : l))
    .join("\n")
    .replace(/\s+$/, "");
}

/** A file's name without its folders. */
export const nameOf = (path: string) =>
  path
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .pop() || path;

/** How long something took: "340 ms", "1.2 sec", "2 min 5 sec" (as the language writes them). */
export function howLong(ms: number) {
  const u = (n: number, unit: string, digits = 0) =>
    formatNumber(n, { style: "unit", unit, unitDisplay: "short", maximumFractionDigits: digits });
  if (ms < 1000) return u(Math.max(1, Math.round(ms)), "millisecond");
  if (ms < 60_000) return u(ms / 1000, "second", ms < 10_000 ? 1 : 0);
  const s = Math.round(ms / 1000);
  return s % 60 ? `${u(Math.floor(s / 60), "minute")} ${u(s % 60, "second")}` : u(Math.floor(s / 60), "minute");
}

const LANGS: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  css: "css",
  scss: "scss",
  less: "less",
  html: "xml",
  htm: "xml",
  xml: "xml",
  svg: "xml",
  vue: "xml",
  md: "markdown",
  markdown: "markdown",
  py: "python",
  rb: "ruby",
  rs: "rust",
  go: "go",
  java: "java",
  kt: "kotlin",
  swift: "swift",
  c: "c",
  h: "c",
  cpp: "cpp",
  hpp: "cpp",
  cc: "cpp",
  cs: "csharp",
  php: "php",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  ps1: "powershell",
  yml: "yaml",
  yaml: "yaml",
  toml: "ini",
  ini: "ini",
  sql: "sql",
  lua: "lua",
  r: "r",
  diff: "diff",
  patch: "diff",
  graphql: "graphql",
  pl: "perl",
  m: "objectivec",
};
/** The highlighter's name for a file's language, by the file's ending ("" when it has none for it). */
export const langOf = (file?: string) =>
  file
    ? LANGS[(/\.([a-z0-9]+)$/i.exec(file)?.[1] || "").toLowerCase()] ||
      (/(^|[\\/])makefile$/i.test(file) ? "makefile" : "")
    : "";
