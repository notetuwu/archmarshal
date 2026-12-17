// The program that runs Prettier (a Node script written into the data folder), and where it is.
import fs from "node:fs";
import path from "node:path";
import { DIR } from "./common";

// ---- The program that runs it ----
// It's written into the data folder (so the installed app, whose server is one bundled file, has it too) and run with
// the Prettier package's folder; it takes one request a line on its input and answers each on a line of its output.
export const RUNNER = `// Archmarshal's Prettier runner (server/code/format.ts writes this file; changes to it are overwritten).
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const pkg = process.argv[2];
const version = JSON.parse(fs.readFileSync(path.join(pkg, "package.json"), "utf8")).version;
const major = parseInt(version, 10) || 0;
let loaded;
async function prettier() {
  if (!loaded) loaded = (async () => {
    // (Its own entry, as a require from the folder that holds its node_modules finds it.)
    const entry = createRequire(path.join(path.dirname(path.dirname(pkg)), "noop.js")).resolve("prettier");
    const m = await import(pathToFileURL(entry).href);
    return m.default && typeof m.default.format === "function" ? m.default : m;
  })();
  return loaded;
}
async function one(q) {
  const p = await prettier();
  p.clearConfigCache?.();
  const info = await p.getFileInfo(q.file, { resolveConfig: true, ...(q.ignore ? { ignorePath: major >= 3 ? [q.ignore] : q.ignore } : {}) });
  if (info.ignored) return { skip: "ignored" };
  if (!info.inferredParser) return { skip: "unknown" };
  const config = (await p.resolveConfig(q.file, { editorconfig: true })) || {};
  const range = q.range ? { rangeStart: q.range[0], rangeEnd: q.range[1] } : {};
  // (The editor holds its text with "\\n" for line ends, and puts the file's own back as it saves.)
  const text = await p.format(q.text, { ...config, filepath: q.file, ...range, endOfLine: "lf" });
  return { text };
}
const send = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
readline.createInterface({ input: process.stdin }).on("line", async (line) => {
  let q;
  try { q = JSON.parse(line); } catch { return; }
  try { send({ id: q.id, version, ...(await one(q)) }); }
  catch (e) {
    const loc = e && e.loc && (e.loc.start || e.loc);
    const first = String((e && e.message) || e).split("\\n")[0].replace(/\\s*\\(\\d+:\\d+\\)\\s*$/, "");
    send({ id: q.id, version, error: first, ...(loc && loc.line ? { line: loc.line, col: loc.column } : {}) });
  }
});
`;
export function runnerFile(): string {
  const file = path.join(DIR, "runner.mjs");
  let now = "";
  try {
    now = fs.readFileSync(file, "utf8");
  } catch {
    /* not written yet */
  }
  if (now !== RUNNER) {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(file, RUNNER);
  }
  return file;
}
