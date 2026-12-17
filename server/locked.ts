// Programs of Archmarshal's own that handle what strangers send, each in a process that's locked down, so that a mistake in
// one (or in Node, or in a library that reads pictures) doesn't hand over the computer:
//   guest      answers the internet for shared folders (server/share/front.ts)
//   pictures   turns pictures, guests' uploads among them, into small JPEGs (server/drive/pictures.ts)
// Three locks, one around the other:
//   · Node's permission model: it reads only the files and folders it's given here, writes none, and starts no other
//     program and no thread. What it isn't given doesn't exist for it.
//   · On Windows, a "low integrity" process as well, which Windows itself refuses to let change anything of the person's:
//     no file, no setting, no other program, whatever code runs in it. Windows gives a process the lower of its starter's
//     integrity and its program file's: so it's started from a copy of the program marked low (data/runtime/).
//   · None of Archmarshal's environment (keys people keep in variables) and a limit on its memory.
// They speak with Archmarshal over the channel Node opens between a process and its child, and end when it ends.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { DATA } from "./store";

const WIN = process.platform === "win32",
  HERE = import.meta.dirname;
// (By what lies here, not by ARCHMARSHAL_PACKAGED: a copy run from source inherits that when the installed app started it.)
const PACKAGED = fs.existsSync(path.join(HERE, "guest.cjs"));
const RUNTIME = path.join(DATA, "runtime");

export type Program = "guest" | "pictures";
const SOURCE: Record<Program, string> = { guest: "share/front-child.ts", pictures: "drive/pictures-child.ts" };

/** The program's code as one file: made when the app is packaged (scripts/package.mjs), else here, from the source. (Named
 *  by what's in it, so two copies of Archmarshal starting at once don't write into each other's.) */
async function script(name: Program): Promise<string> {
  if (PACKAGED) return path.join(HERE, `${name}.cjs`);
  const { build } = await import("esbuild"),
    root = path.dirname(HERE),
    dir = path.join(root, "node_modules", ".cache", "archmarshal");
  const { outputFiles } = await build({
    entryPoints: [path.join(HERE, SOURCE[name])],
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    write: false,
    logLevel: "silent",
    external: ["sharp", "heic-decode"],
  });
  const code = outputFiles[0].contents,
    file = path.join(dir, `${name}-${crypto.createHash("sha256").update(code).digest("hex").slice(0, 16)}.cjs`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dir, { recursive: true });
    for (const old of fs.readdirSync(dir))
      if (old.startsWith(`${name}-`))
        try {
          if (Date.now() - fs.statSync(path.join(dir, old)).mtimeMs > 7 * 86_400_000) fs.rmSync(path.join(dir, old));
        } catch {
          /* in use */
        }
    const tmp = `${file}.${process.pid}`;
    fs.writeFileSync(tmp, code);
    fs.renameSync(tmp, file);
  }
  return file;
}

async function sha(file: string): Promise<string> {
  const h = crypto.createHash("sha256");
  await pipeline(fs.createReadStream(file), h);
  return h.digest("hex");
}
let own: Promise<string> | null = null;
let making: Promise<unknown> = Promise.resolve();
/** The copy of this program (Node, or the installed Archmarshal.exe) that's marked low. Looked at before each start: a low
 *  process may change low files, so what's started must be what was copied. */
function lowCopy(): Promise<string> {
  const job = making.then(async () => {
    const want = await (own ??= sha(process.execPath)),
      file = path.join(RUNTIME, `archmarshal-locked-${want.slice(0, 12)}.exe`);
    if (fs.existsSync(file) && (await sha(file)) === want) {
      await low(file);
      return file;
    }
    fs.mkdirSync(RUNTIME, { recursive: true });
    // (Those of older versions go; one still running can't, and goes next time.)
    for (const old of fs.readdirSync(RUNTIME))
      if (old.startsWith("archmarshal-locked-"))
        try {
          fs.rmSync(path.join(RUNTIME, old));
        } catch {
          /* running */
        }
    await fsp.copyFile(process.execPath, file);
    await low(file);
    return file;
  });
  making = job.catch(() => {});
  return job;
}
const low = (file: string) =>
  new Promise<void>((ok, fail) =>
    execFile(
      path.join(process.env.SystemRoot || "C:\\Windows", "System32", "icacls.exe"),
      [file, "/setintegritylevel", "L"],
      { windowsHide: true, timeout: 20_000 },
      (e) => (e ? fail(new Error("Windows didn't mark the program low.")) : ok()),
    ),
  );

/** (Node reads NODE_OPTIONS with "…" around what holds spaces, and \ before a " or a \.) */
const quoted = (s: string) => `"${s.replace(/[\\"]/g, "\\$&")}"`;
/** Whether the last one started could be marked low (null: none yet, or not Windows): Settings → Sharing says so if not. */
let marked: boolean | null = null;
export const lockedLow = () => marked;

/** Starts one. `read`: the files and folders (with all that's in them) it may read. `addons`: it loads a library with a
 *  program of its own (sharp). `memory`: for its own data, in MB. `code`: another script in its place (tests, to try the locks). */
export async function startLocked(
  name: Program,
  o: { read: string[]; addons?: boolean; memory: number },
  code?: string,
): Promise<ChildProcess> {
  const file = code ?? (await script(name));
  let exe = process.execPath;
  if (WIN) {
    try {
      exe = await lowCopy();
      marked = true;
    } catch (e) {
      marked = false;
      console.error(`[locked] ${name} runs without Windows' own lock:`, (e as Error).message);
    } // (A disk without such marks, as a USB stick's. The other locks hold.)
  }
  // (The installed app's program starts its app folder's start.cjs first, packaging/launcher.cjs.)
  const read = [...(PACKAGED ? [HERE] : [file]), ...o.read];
  const flags = [
    "--permission",
    ...new Set(read.map((p) => `--allow-fs-read=${path.resolve(p)}`)),
    ...(o.addons ? ["--allow-addons"] : []),
    `--max-old-space-size=${o.memory}`,
    "--disable-warning=ExperimentalWarning",
    "--disable-warning=SecurityWarning",
  ];
  fs.mkdirSync(RUNTIME, { recursive: true });
  const env: NodeJS.ProcessEnv = {
    NODE_OPTIONS: flags.map(quoted).join(" "),
    ARCHMARSHAL_AS_NODE: "1",
    ...(PACKAGED ? { ARCHMARSHAL_APP: HERE } : {}),
  };
  for (const k of ["SystemRoot", "TZ", "LANG", "LC_ALL"]) if (process.env[k]) env[k] = process.env[k];
  env.PORTAL_DIST = process.env.PORTAL_DIST ? path.resolve(process.env.PORTAL_DIST) : path.join(process.cwd(), "dist");
  const child = spawn(exe, [file], {
    cwd: RUNTIME,
    env,
    stdio: ["ignore", "pipe", "pipe", "ipc"],
    serialization: "advanced",
    windowsHide: true,
  });
  for (const out of [child.stdout!, child.stderr!])
    out.on("data", (b: Buffer) => console.error(`[${name}] ${b.toString().trimEnd().slice(0, 2000)}`));
  child.on("error", (e) => console.error(`[${name}]`, e.message));
  return child;
}

/** Says something to one; nothing happens when it's gone. */
export function tell(child: ChildProcess, message: object): void {
  if (child.connected)
    try {
      child.send(message, () => {
        /* gone meanwhile */
      });
    } catch {
      /* the same */
    }
}
/** Ends one, and waits until it has. */
export function endLocked(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return Promise.resolve();
  child.ref(); // (Waited for, even one let go of before.)
  return new Promise((ok) => {
    child.once("exit", () => ok());
    child.kill();
  });
}
