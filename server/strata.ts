// Strata, managed from Settings → AI models beside Ollama: whether its Terminal is installed, installing it (on
// Windows, by running the command its README gives), the models it has, getting one and running it, stopping it, and
// starting the model last run when Archmarshal starts (if Settings says so).
//
// Strata differs from Ollama in two ways that shape this file. It serves ONE model at a time, loaded when it starts
// (the OpenAI chat API on port 8080), so "running Strata" always means "running a model". And it has no API for
// its models: everything goes through its command, `strata` (github.com/Niko1221/Strata, docs/TERMINAL_LAUNCH.md):
//   strata launch --family F --model M --yes --no-tui    download what's missing, serve, print the address, return
//   strata launch --family F --model M --plan --output json   what that would do and download; changes nothing
//   strata launch --stop                                  stop what it serves
//   strata models list --installed --output json          the models set up on this computer
//   strata update --check --output json                   what the signed update feed offers that is newer
//   strata update --yes --output jsonl                    get and put in place a newer Terminal and engine
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gpuInfo } from "./ollama";
import { programUpdate } from "./program-update";
import { DATA, readSettings, writeSettings } from "./store";
import { REPO, SUGGESTED, getFile, listRepo } from "./strata-hf";
import { cardHeld, gameMode, heldWords } from "./gamestate";
import { loadedLocal, roomForStrata } from "./local";
import { runStates } from "./runs";
import { limitBytes, proxyRate, strataProxy } from "./strata-net";
import { compareVersions } from "../shared/update";
import type { StrataDownload, StrataState, StrataStatus } from "../shared/strata";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const strataUrl = () => readSettings().ai.strataUrl;
/** The context a model is started with, in tokens: the one chosen in the settings (128k unless changed). Measured on
 *  an RTX 4090 with Qwen4 Balanced and one request at a time: 128k costs about 90 of the model's 10,240 parts their
 *  place on the card (they go to RAM) and about 3 GB more RAM than 32k, with no loss of speed on a short answer. */
const strataContext = () => readSettings().ai.strataCtx;
/** The context the model being served was started with (0: nothing is served, or the server doesn't say). */
const servedContext = () =>
  fetch(`${strataUrl()}/health`, { signal: AbortSignal.timeout(800) })
    .then((r) => r.json())
    .then(
      (d: any) => Number(d?.max_context) || 0,
      () => 0,
    );
/** Only a Strata at a local address is started or stopped from here: another address may be another machine. */
const localPort = () => {
  const m = strataUrl().match(/^http:\/\/(?:127\.0\.0\.1|localhost):(\d+)$/);
  return m ? Number(m[1]) : 0;
};

// ---- The program ------------------------------------------------------------------------------------------------------

/** Strata's command where its installer puts it, or null if it isn't installed. */
function strataBin(): string | null {
  const isFile = (p: string) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  };
  const places =
    process.platform === "win32"
      ? [
          path.join(
            process.env.STRATA_DATA_DIR || path.join(process.env.LOCALAPPDATA || "", "Strata"),
            "terminal",
            "current",
            "bin",
            "strata.cmd",
          ),
        ]
      : [path.join(os.homedir(), ".local", "bin", "strata"), "/usr/local/bin/strata", "/opt/homebrew/bin/strata"];
  return places.find(isFile) || null;
}

/** Starts `strata` with these arguments, hidden. Every argument is a plain word checked by the caller (no spaces or
 *  quotes), which is what lets the Windows command line be put together here: a .cmd can only be run through cmd.exe. */
function spawnStrata(args: string[], more: Record<string, string> = {}): ChildProcess {
  const bin = strataBin();
  if (!bin) throw new Error("Strata isn't installed.");
  const env = { ...process.env, NO_COLOR: "1", PYTHONUTF8: "1", ...more };
  if (process.platform === "win32")
    return spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `""${bin}" ${args.join(" ")}"`], {
      windowsHide: true,
      windowsVerbatimArguments: true,
      env,
    });
  return spawn(bin, args, { env });
}

/** Runs `strata` to its end: its exit code and what it printed. */
function strata(args: string[], ms = 30_000): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    let child: ChildProcess;
    try {
      child = spawnStrata(args);
    } catch (e) {
      return resolve({ code: -1, out: "", err: errMsg(e) });
    }
    let out = "",
      err = "";
    const timer = setTimeout(() => {
      err ||= "Strata took too long to answer.";
      killTree(child);
    }, ms);
    child.stdout?.on("data", (c: Buffer) => {
      out += c.toString("utf8");
    });
    child.stderr?.on("data", (c: Buffer) => {
      err += c.toString("utf8");
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: -1, out, err: errMsg(e) });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, out, err });
    });
  });
}
/** The JSON object a `--output json` command prints (its last line that is one). */
function jsonOf(out: string): any {
  for (const line of out.trim().split(/\r?\n/).reverse()) {
    try {
      const d = JSON.parse(line);
      if (d && typeof d === "object") return d;
    } catch {
      /* not that line */
    }
  }
  return null;
}
/** Ends a process and everything it started (on Windows `strata.cmd` is cmd.exe starting Python). */
function killTree(child: ChildProcess) {
  if (!child.pid) return;
  if (process.platform === "win32")
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on(
      "error",
      () => {},
    );
  else child.kill();
}

// ---- What it serves, and what it has ----------------------------------------------------------------------------------

const up = () =>
  fetch(`${strataUrl()}/health`, { signal: AbortSignal.timeout(800) }).then(
    (r) => r.ok,
    () => false,
  );
/** What Strata's /health says: it answers as soon as its server is up, while the model is still being read onto the
 *  card, and says so (`loaded` false; its /v1/models lists the model only once it's loaded). null: nothing answers. */
const health = () =>
  fetch(`${strataUrl()}/health`, { signal: AbortSignal.timeout(800) })
    .then(
      (r) => (r.ok ? r.json() : null),
      () => null,
    )
    .then(
      (d: any) => (d && typeof d === "object" ? { model: String(d.model || ""), loaded: d.loaded !== false } : null),
      () => null,
    );
/** Whether Strata is installed here, and whether it serves a model now. */
export const strataState = async () => ({ installed: !!strataBin(), running: await up() });
/** The names of the model being served (its /v1/models). */
const serving = (ms = 1500) =>
  fetch(`${strataUrl()}/v1/models`, { signal: AbortSignal.timeout(ms) })
    .then((r) => r.json())
    .then(
      (d: any) => (Array.isArray(d?.data) ? d.data.map((m: any) => String(m.id)) : []),
      () => [] as string[],
    );

let version: string | null = null;
async function strataVersion(): Promise<string> {
  // ("strata 0.2.29 (build 0.1.78; python 3.12.15 at …)": the first number is Strata's own.)
  if (version === null && strataBin())
    version = (await strata(["--version"], 15_000)).out.match(/\d+\.\d+\.\d+/)?.[0] || "";
  return version || "";
}

interface Installed {
  id: string;
  problem: string;
  /** The folder its run config is in (Strata's list says where each model was set up). */ dir: string;
}
let installedCache: { at: number; models: Installed[] } | null = null;
/** The models set up on this computer (Strata is asked at most every 20 seconds: its command takes a moment to start). */
async function installedModels(): Promise<Installed[]> {
  if (!strataBin()) return [];
  if (installedCache && Date.now() - installedCache.at < 20_000) return installedCache.models;
  const d = jsonOf((await strata(["models", "list", "--installed", "--output", "json"])).out);
  const list: any[] = Array.isArray(d?.models) ? d.models : Array.isArray(d?.result?.models) ? d.result.models : [];
  const models = list
    .filter((m) => m?.id && m.component_status !== "retired")
    .map((m) => ({
      id: String(m.id),
      problem: m.component_status === "invalid" ? String(m.error || "its settings can't be read").slice(0, 200) : "",
      dir: String(m.install_dir || d?.install_dir || ""),
    }));
  installedCache = { at: Date.now(), models };
  return models;
}

// ---- The models Strata offers ---------------------------------------------------------------------------------------------

/** One model of Strata's catalog. `sizeGb`: what is still to download for it (all of it while none is here). `fit`: Strata's own word for this computer ("fits", "tight", "slower", "disk"…). */
interface CatalogModel {
  family: string;
  familyTitle: string;
  model: string;
  id: string;
  about: string;
  sizeGb: number;
  fit: string;
  fitWords: string;
  installed: boolean;
  recommended: boolean;
  experimental: boolean;
}

/** Strata's command has no way to print its catalog, but the Terminal is a Python program that ships its own Python:
 *  the list its `strata launch` screens show is asked of that (strata_cli/launch/catalog.py), sized up for this
 *  computer. This reaches into Strata, so a newer Strata may break it; then the three Qwen4 builds below are offered
 *  and anything else is got by typing its name. */
const CATALOG_PY = [
  "import sys, json",
  "sys.path.insert(0, '.')",
  "from strata_cli.launch.catalog import Catalog",
  "keys = ('family', 'family_title', 'model', 'id', 'about', 'download_gb', 'verdict', 'words', 'installed', 'recommended', 'offered', 'experimental', 'custom')",
  "print(json.dumps([{k: getattr(r, k, None) for k in keys} for r in Catalog().rows()]))",
].join("\n");
/** `strata update` puts a newer Terminal beside the installed one (components/control), and the command hands over to
 *  it (strata_cli/handover.py): its catalog is the one to read then. */
function newerControl(root: string): string {
  if (!root) return root;
  try {
    const own =
      process.platform === "win32"
        ? path.join(process.env.LOCALAPPDATA || "", "Strata")
        : path.join(os.homedir(), ".local", "share", "strata");
    const base = path.join(process.env.STRATA_COMPONENTS_DIR || path.join(own, "components"), "control");
    const folder = path.join(
      base,
      path.basename(
        String(JSON.parse(fs.readFileSync(path.join(base, "active.json"), "utf8").replace(/^﻿/, "")).folder),
      ),
    );
    const version = (dir: string) => fs.readFileSync(path.join(dir, "VERSION"), "utf8").trim();
    return compareVersions(version(folder), version(root)) > 0 && fs.existsSync(path.join(folder, "strata.py"))
      ? folder
      : root;
  } catch {
    return root;
  }
}
const FALLBACK: CatalogModel[] = [
  ["Compact", 34.5, "the smallest build: for a 12 to 16 GB graphics card"],
  ["Balanced", 45.7, "the middle build: for a 24 GB graphics card"],
  ["Ultra", 50.7, "the best quality: for a card of 32 GB or more"],
].map(([model, sizeGb, about]) => ({
  family: "qwen4-35b-a3b",
  familyTitle: "Qwen Qwen4-35B-A3B",
  model: String(model),
  id: `qwen4-35b-a3b-${String(model).toLowerCase()}`,
  about: String(about),
  sizeGb: Number(sizeGb),
  fit: "",
  fitWords: "",
  installed: false,
  recommended: false,
  experimental: false,
}));

let catalogCache: { at: number; models: CatalogModel[]; whole: boolean } | null = null;
/** The catalog (asked at most every 10 minutes, and again after a model was got). `whole`: it is Strata's own list. */
async function catalog(): Promise<{ models: CatalogModel[]; whole: boolean }> {
  if (catalogCache && Date.now() - catalogCache.at < 10 * 60_000) return catalogCache;
  // The Terminal's own folder: one up from where the command really is. (On Linux and macOS the command on the PATH,
  // ~/.local/bin/strata, is a link into that folder: followed first, or the folder would be taken for ~/.local.)
  const bin = strataBin();
  let root = "";
  try {
    root = bin ? path.join(path.dirname(fs.realpathSync(bin)), "..") : "";
  } catch {
    /* a link to nowhere: no catalog */
  }
  root = newerControl(root);
  const python = [
    path.join(root, "python", "python.exe"),
    path.join(root, "python", "bin", "python3"),
    path.join(root, "python", "bin", "python"),
  ].find((p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  });
  let rows: any[] = [];
  if (python)
    rows = await new Promise<any[]>((resolve) => {
      const child = spawn(python, ["-I", "-c", CATALOG_PY], {
        cwd: root,
        windowsHide: true,
        env: { ...process.env, PYTHONUTF8: "1", PYTHONNOUSERSITE: "1" },
      });
      let out = "";
      const timer = setTimeout(() => child.kill(), 60_000);
      child.stdout.on("data", (c: Buffer) => {
        out += c.toString("utf8");
      });
      child.on("error", () => {
        clearTimeout(timer);
        resolve([]);
      });
      child.on("close", () => {
        clearTimeout(timer);
        const d = jsonOf(out);
        resolve(Array.isArray(d) ? d : []);
      });
    });
  const models = rows
    .filter((r) => r?.family && r.model && r.id && r.offered !== false && !r.custom)
    .map((r): CatalogModel => ({
      family: String(r.family),
      familyTitle: String(r.family_title || r.family),
      model: String(r.model),
      id: String(r.id),
      about: String(r.about || "").slice(0, 400),
      sizeGb: Number(r.download_gb) || 0,
      fit: String(r.verdict || ""),
      fitWords: String(r.words || ""),
      installed: r.installed === true,
      recommended: r.recommended === true,
      experimental: r.experimental === true,
    }));
  catalogCache = { at: Date.now(), models: models.length ? models : FALLBACK, whole: models.length > 0 };
  return catalogCache;
}
/** How Strata names its installed models: the family's tag, then the size ("qwen4-35b-a3b-ud-q4_k_xl"). The first
 *  family, Qwen3.8-Flash-Next, has no tag ("q2_0"). For when the catalog can't be read. */
const FAMILY_TAGS: [tag: string, family: string][] = [
  ["qwen4-35b-a3b-", "qwen4-35b-a3b"],
  ["inkling-2-mini-", "inkling-2-mini"],
  ["ling-3.2-air-", "ling-3.2-air"],
  ["hy4-flash-", "hy4-flash"],
  ["ornith-1.5-35b-a3b-", "ornith"],
  ["qwen36-", "qwen36"],
  ["unsloth-", "unsloth"],
  ["swift-", "swift"],
  ["coder-", "coder"],
  ["gyro-", "gyro"],
  ["nvfp4-", "nvfp4"],
];
/** What to launch for an installed model's id: the catalog's family and size; without the catalog, the id taken
 *  apart by its family's tag (a size can have dashes of its own, "ud-q4_k_xl", so not just the id's last part). */
// ---- Builds others made (uncensored ones, say), got from Hugging Face (strata-hf.ts) -------------------------------------
/** A build of a model Strata runs that isn't in its catalog: its file here, and where it came from. Started with
 *  `--model-path` every time, so it doesn't matter how Strata itself lists it. Kept in Archmarshal's data folder. */
interface Custom {
  label: string;
  repo: string;
  file: string;
  path: string;
  size: number;
}
const CUSTOM_FILE = path.join(DATA, "strata-custom.json");
const customs = (): Custom[] => {
  try {
    const l = JSON.parse(fs.readFileSync(CUSTOM_FILE, "utf8"));
    return Array.isArray(l) ? l : [];
  } catch {
    return [];
  }
};
const saveCustoms = (l: Custom[]) => fs.writeFileSync(CUSTOM_FILE, JSON.stringify(l, null, 1));
const customOf = (id: string) => customs().find((c) => c.label.toLowerCase() === id.toLowerCase());
/** The name a build goes by: its repository's model name and its size ("qwen4-35b-a3b-heretic-iq3_m"). */
const customLabel = (repo: string, quant: string) =>
  `${repo.split("/")[1].replace(/-gguf$/i, "")}-${quant}`
    .toLowerCase()
    .replace(/[^\w.-]+/g, "-")
    .slice(0, 60);

async function specOf(id: string): Promise<{ family: string; model: string }> {
  if (customOf(id)) return { family: "", model: customOf(id)!.label };
  const low = id.toLowerCase(),
    m = (await catalog()).models.find((x) => x.id.toLowerCase() === low);
  if (m) return { family: m.family, model: m.model };
  const known = FAMILY_TAGS.find(([tag]) => low.startsWith(tag));
  return known ? { family: known[1], model: id.slice(known[0].length) } : { family: "qwen", model: id };
}

// ---- How far a download really is ---------------------------------------------------------------------------------------

let dataDir: string | null = null;
/** Strata's own data folder (Strata-data: the models and the packs), as it says itself; asked once. */
async function strataDataDir(): Promise<string> {
  if (dataDir === null) {
    const d = jsonOf(
      (await strata(["models", "explain", "Compact", "--family", "qwen4-35b-a3b", "--output", "json"])).out,
    );
    dataDir = typeof d?.data_dir === "string" && d.data_dir ? d.data_dir : "";
  }
  return dataDir || "";
}
/** Where Strata keeps its model files. */
async function strataModelsDir(): Promise<string> {
  const d = await strataDataDir();
  return d ? path.join(d, "models") : "";
}
/** The file being downloaded now, and how much of it is here. Strata prints its progress only every tenth, and a
 *  download in pieces reserves the file's room ahead, so neither its lines nor the file's size say this: the list
 *  of finished pieces beside the file does (<name>.part.chunks: { total, chunk, done: [[from, to), …] }). */
export function downloadNow(
  dir: string,
  since: number,
): {
  file: string;
  done: number;
  total: number;
  /** Bytes of the model's files got before this one, and which file this is (1, 2…). */ before: number;
  nth: number;
} | null {
  let newest: { file: string; done: number; total: number; at: number; folder: string } | null = null;
  const look = (folder: string, depth: number) => {
    let names: fs.Dirent[] = [];
    try {
      names = fs.readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const n of names) {
      const full = path.join(folder, n.name);
      if (n.isDirectory()) {
        if (depth < 3) look(full, depth + 1);
        continue;
      }
      if (!n.name.endsWith(".part.chunks")) continue;
      try {
        const d = JSON.parse(fs.readFileSync(full, "utf8")),
          at = fs.statSync(full).mtimeMs,
          total = Number(d.total),
          chunk = Number(d.chunk);
        if (!(total > 0) || !(chunk > 0) || !Array.isArray(d.done)) continue;
        const done = Math.min(
          total,
          d.done.reduce((sum: number, r: any) => sum + (Number(r?.[1]) - Number(r?.[0]) || 0) * chunk, 0),
        );
        if (!newest || at > newest.at)
          newest = { file: n.name.slice(0, -".part.chunks".length), done, total, at, folder };
      } catch {
        /* being written this moment: read next time */
      }
    }
  };
  if (dir) look(dir, 0);
  const now = newest as { file: string; done: number; total: number; at: number; folder: string } | null;
  // (One not touched for two minutes is a download that was given up, not this one; nor is one last touched before this
  // start: a model that was only being loaded was said to be downloading what a cancelled one had left, 2026-12-14.)
  if (!now || Date.now() - now.at > 120_000 || now.at < since) return null;
  // A model in several files ("…-00002-of-00003.gguf") gets them one after the other: the earlier parts of this same
  // model that are whole beside it are what came before. Only those: the folder also holds other models of the family
  // (Balanced beside UD-IQ4_XS), which aren't part of this download.
  let before = 0,
    nth = 1;
  const part = /^(.*)-(\d+)-of-(\d+)(\.[^.]+)$/.exec(now.file);
  if (part) {
    nth = Number(part[2]);
    for (let i = 1; i < nth; i++) {
      const name = `${part[1]}-${String(i).padStart(part[2].length, "0")}-of-${part[3]}${part[4]}`;
      try {
        before += fs.statSync(path.join(now.folder, name)).size;
      } catch {
        /* not there (yet): left out */
      }
    }
  }
  return { file: now.file, done: now.done, total: now.total, before, nth };
}
const WORD = /^[\w.\-]{1,60}$/;
/** A model is started with a set context and one request at a time. Left to itself Strata takes two requests at once,
 *  and the memory two conversations of 131k tokens need no longer fits a 24 GB card beside the model: measured on an
 *  RTX 4090 with Qwen4 Balanced, 4 GB then spilled into shared system memory and answers came at 0.1 tokens a second.
 *  With one request it fits: 97 tokens a second at 32k and at 131k alike. */
// (Its picture reader on the processor: on the card it takes 1 to 1.4 GB the model needs, and with the computer's own
// windows on the card too, Windows then moves part of the model to main memory and every word waits on the bus. On the
// processor pictures still work, read a little slower. If the model stops reusing what it read (every request reading
// the whole conversation again: "reused 0" in Strata's /metrics), the reader is the first suspect; the start that showed
// that on 2026-12-10 also had STRATA_VRAM_FREE=1 set, and it reused again without it: that setting did it.
// The conversation memory at half the size (--kv q4_0): it grows on the card with the conversation, and a long one
// (48k tokens) pushed the model off the card again; reading it went from about 2,000 tokens a second to 150.)
const launchArgs = (family: string, model: string) => [
  "launch",
  ...((c) =>
    c && !family
      ? ["--model-path", c.path, "--custom-label", c.label]
      : [...(family ? ["--family", family] : []), "--model", model])(customOf(model)),
  "--context",
  String(strataContext()),
  "--parallel",
  "1",
  "--vision",
  "cpu",
  "--kv",
  "q4_0",
  // (How hard it thinks: Qwen4-35B-A3B's own levels. Other families take the word and leave it be; checked with --plan.)
  "--effort",
  readSettings().ai.strataEffort,
  ...(localPort() && localPort() !== 8080 ? ["--port", String(localPort())] : []),
];

/** What Strata's `--plan` says of starting the model last run (else the first installed) with this context, for the
 *  line under Settings' Context row: its warnings, and nothing else, because that is all it gives. Asked on 2026-12-12
 *  of Strata 0.2.29 at 32k to 1M: no figure for the card, the RAM or the model's parts that leave the card, and no word
 *  on speed; Qwen4's builds leave their memory notes out of the plan on purpose (its check_qwen4 says so), so the only
 *  thing that changes with the size is "more than the model was trained on (256K)" past 256k. The plan reads the
 *  computer's whole memory, not what is free, so a model that is loaded doesn't change it. null: no line (Strata isn't
 *  installed, no model was set up, or it is too old to plan in JSON). Kept per model and size for ten minutes. */
const ctxPlans = new Map<
  string,
  { at: number; plan: Promise<{ model: string; context: number; warnings: string[] } | null> }
>();
async function contextPlan(context: number) {
  if (!strataBin()) return null;
  let [family, model] = readSettings().ai.strataModel.split("/");
  if (!model) {
    const first = (await installedModels()).find((m) => !m.problem);
    if (!first) return null;
    ({ family, model } = await specOf(first.id));
  }
  const args = launchArgs(family, model).map((a, i, all) => (all[i - 1] === "--context" ? String(context) : a)),
    key = args.join(" ");
  const kept = ctxPlans.get(key);
  if (kept && Date.now() - kept.at < 10 * 60_000) return kept.plan;
  const plan = strata([...args, "--plan", "--output", "json"], 90_000).then((r) => {
    const d = jsonOf(r.out);
    if (!d?.ok || !d.plan) {
      ctxPlans.delete(key);
      return null;
    }
    return {
      model: String(d.plan.model?.model || model),
      context,
      warnings: (Array.isArray(d.plan.warnings) ? d.plan.warnings : []).map(String).slice(0, 4),
    };
  });
  ctxPlans.set(key, { at: Date.now(), plan });
  return plan;
}

// ---- Getting and running a model ----------------------------------------------------------------------------------------

/** `file`, `done`, `total`, `rate`: the file being downloaded now, its bytes here and in all, and bytes a second.
 *  A model is several files got one after the other: `nth` is which one this is, `allDone` the bytes of all of them
 *  here so far, `allTotal` the model's whole download as Strata's catalog gives it (0: not known). */
interface Job {
  family: string;
  model: string;
  /** The model's own name (what Strata serves it as), when it was started by that. */ id?: string;
  phase: "running" | "paused" | "done" | "error";
  line: string;
  pct: number | null;
  file: string;
  done: number;
  total: number;
  rate: number;
  nth?: number;
  allDone?: number;
  allTotal?: number;
  log: string[];
  error: string;
  started: number;
  /** When it ended (done, failed or cancelled). */ ended?: number;
  /** Its download goes through the pacing proxy (strata-net.ts). */ proxied?: boolean;
  /** A build got from Hugging Face by Archmarshal itself (strata-hf.ts), not by Strata. */ hf?: {
    repo: string;
    file: string;
    dest: string;
    size: number;
  };
}
// (Kept on globalThis, so a server that loads this file again while developing still knows the download under way.)
const live: {
  job: Job | null;
  child: ChildProcess | null;
  /** Stops Archmarshal's own download of a build. */ abort?: AbortController;
  watch?: ReturnType<typeof setInterval>;
  /** A stop under way since then (0: none). */ stopping?: number;
  /** The model last seen served, for a moment its list doesn't answer. */ lastServed?: string;
} = ((globalThis as any).__strataJob ||= { job: null, child: null });
/** The job ends: done, or failed with this error ("Cancelled" for one stopped on purpose). */
function endJob(job: Job, error = "") {
  job.phase = error ? "error" : "done";
  if (error) job.error = error;
  job.rate = 0;
  job.ended = Date.now();
}
/** `strata launch --stop`, said as "Stopping" meanwhile by every view. */
async function stopServed(ms = 200_000) {
  live.stopping = Date.now();
  try {
    return await strata(["launch", "--stop"], ms);
  } finally {
    live.stopping = 0;
  }
}

/** Looks every two seconds at how far the job's download is, until the job ends. */
function watchJob(mine: Job) {
  clearInterval(live.watch);
  const seen: [at: number, done: number][] = [];
  let forFile = "",
    whole = 0;
  const watch = (live.watch = setInterval(async () => {
    if (mine.phase !== "running") return clearInterval(watch);
    const now = downloadNow(await strataModelsDir(), mine.started);
    if (!now) {
      if (mine.file)
        Object.assign(mine, { file: "", done: 0, total: 0, rate: 0, pct: null, nth: 0, allDone: 0, allTotal: 0 });
      seen.length = 0;
      return;
    }
    if (now.file !== mine.file) seen.length = 0;
    seen.push([Date.now(), now.done]);
    // (Pieces finish in bursts, 16 at a time: the speed is taken over three minutes, so it doesn't read 0 between them.)
    while (seen.length > 2 && seen[0][0] < Date.now() - 180_000) seen.shift();
    const secs = (seen[seen.length - 1][0] - seen[0][0]) / 1000;
    // The whole download: what was here before this file, and what the catalog says is still missing as this file
    // starts (its figure is what is left to get, this file included, so it is asked afresh for each file).
    if (now.file !== forFile) {
      forFile = now.file;
      catalogCache = null;
      const left =
        ((await catalog()).models.find(
          (m) => m.family === mine.family && m.model.toLowerCase() === mine.model.toLowerCase(),
        )?.sizeGb || 0) * 1e9;
      whole = left >= now.total * 0.99 ? now.before + left : 0;
    }
    // (Through the proxy its speed is counted as the bytes pass, second by second; else from the pieces finished.)
    const counted = mine.proxied ? proxyRate() : null;
    Object.assign(mine, {
      file: now.file,
      done: now.done,
      total: now.total,
      nth: now.nth,
      allDone: now.before + now.done,
      allTotal: whole,
      pct: (now.done / now.total) * 100,
      rate: counted?.active ? counted.rate : secs > 10 && now.done > seen[0][1] ? (now.done - seen[0][1]) / secs : 0,
    });
  }, 2000));
  watch.unref();
  return watch;
}
// (This file loaded again while a download runs: it is watched by this copy's code from here on.)
if (live.job?.phase === "running") watchJob(live.job);

/** A start of Strata's that goes on without this server knowing of it (the server was started again meanwhile, while
 *  developing or after a crash; Strata's own program keeps downloading and starting): taken up again as the job, so
 *  Settings and the chats show how far it is, until that program ends. */
/** A start of this Strata's that runs as a program now ("pid|command line"), "" when none: the one in STRATA_DATA_DIR
 *  when that's set, so a copy of Archmarshal for trying things out never sees the real one's. Windows only. */
function launchProcess(): Promise<string> {
  const bin = strataBin();
  if (process.platform !== "win32" || !bin) return Promise.resolve("");
  const home = path.dirname(path.dirname(bin)).toLowerCase();
  const ps =
    "Get-CimInstance Win32_Process -Filter \"name='python.exe'\" | Where-Object { $_.CommandLine -like '*strata.py*launch*' -and $_.CommandLine -notlike '*--stop*' -and $_.CommandLine -notlike '*--plan*' } | ForEach-Object { \"$($_.ProcessId)|$($_.CommandLine)\" }";
  return new Promise((resolve) => {
    const child = spawn("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true });
    let out = "";
    child.stdout.on("data", (d) => {
      out += d;
    });
    child.on("error", () => resolve(""));
    child.on("close", () => resolve((out.split(/\r?\n/).find((l) => l.toLowerCase().includes(home)) || "").trim()));
  });
}
function adoptRunning() {
  if (live.job) return;
  void launchProcess().then((ours) => {
    const [pidText, line = ""] = ours.split("|"),
      pid = Number(pidText);
    const family = /--family\s+(\S+)/.exec(line)?.[1] || "",
      model = /--model\s+(\S+)/.exec(line)?.[1] || "";
    if (!pid || !model || live.job) return;
    const mine: Job = (live.job = {
      family,
      model,
      phase: "running",
      line: "Going on with the start that was under way…",
      pct: null,
      file: "",
      done: 0,
      total: 0,
      rate: 0,
      log: [],
      error: "",
      started: Date.now(),
    });
    watchJob(mine);
    // (Its program's lines don't reach this server any more: its end is seen by it being gone.)
    const ended = setInterval(async () => {
      if (mine.phase !== "running") return clearInterval(ended);
      try {
        process.kill(pid, 0);
        return;
      } catch {
        /* gone */
      }
      clearInterval(ended);
      if (await up()) {
        endJob(mine);
        mine.line = "Running";
        writeSettings({ ai: { strataModel: `${family}/${model}` } });
      } else endJob(mine, "Strata's start ended without a model running. Look at Settings → Local models → Strata.");
    }, 3000);
    ended.unref();
  });
}
adoptRunning();

/** Downloads what the model still needs and serves it, in the background; the job says how far it is: Strata's last
 *  line, and while a file downloads, how much of it is here. */
function launch(family: string, model: string, restart: boolean, id?: string, afresh = false) {
  if (live.job?.phase === "running") return;
  const mine: Job = (live.job = {
    family,
    model,
    ...(id ? { id } : {}),
    phase: "running",
    line: "Starting…",
    pct: null,
    file: "",
    done: 0,
    total: 0,
    rate: 0,
    log: [],
    error: "",
    started: Date.now(),
  });
  const watch = watchJob(mine);
  // (Strata never restarts a model that already serves these very choices, it only prints its address: started
  // afresh means stopped first.)
  // (And what Ollama or another server has loaded is taken out first: two at once don't fit the graphics card.)
  void (async () => {
    try {
      await roomForStrata();
    } catch (e) {
      if (mine.phase === "running") endJob(mine, errMsg(e));
      clearInterval(watch);
      return;
    }
    if (afresh && mine.phase === "running") {
      mine.line = "Stopping the model that runs…";
      await strata(["launch", "--stop"], 200_000);
    }
    // (Its downloads go through the pacing proxy, so the speed limit applies, also when it's changed meanwhile.)
    const proxy = await strataProxy().catch(() => "");
    if (mine.phase === "running" && live.job === mine) begin(proxy);
    else clearInterval(watch);
  })();
  function begin(proxy: string) {
    let child: ChildProcess;
    // --yes never restarts a model that is serving other choices; --restart does (asked for by a click on Run).
    try {
      child = spawnStrata(
        [...launchArgs(family, model), "--yes", "--no-tui", ...(restart ? ["--restart"] : [])],
        proxy ? { HTTPS_PROXY: proxy, NO_PROXY: "127.0.0.1,localhost,::1" } : {},
      );
    } catch (e) {
      endJob(mine, errMsg(e));
      return;
    }
    mine.proxied = !!proxy;
    live.child = child;
    const keep = (chunk: Buffer) => {
      for (const raw of chunk.toString("utf8").split(/[\r\n]+/)) {
        const line = raw
          .replace(/^\s*\[[!X]\]\s*/, "")
          .trim()
          .slice(0, 300);
        if (!line) continue;
        mine.line = line;
        mine.log.push(line);
        const of = line.match(/([\d.]+) of ([\d.]+) GB/),
          pct = line.match(/(\d{1,3}(?:\.\d+)?)\s?%/);
        if (!mine.file)
          mine.pct =
            of && Number(of[2])
              ? Math.min(100, (Number(of[1]) / Number(of[2])) * 100)
              : pct
                ? Math.min(100, Number(pct[1]))
                : /download/i.test(line)
                  ? mine.pct
                  : null;
      }
      mine.log.splice(0, Math.max(0, mine.log.length - 40));
    };
    child.stdout?.on("data", keep);
    child.stderr?.on("data", keep);
    child.on("error", (e) => {
      if (mine.phase === "running") endJob(mine, errMsg(e));
    });
    child.on("close", async (code) => {
      if (live.child === child) live.child = null;
      clearInterval(watch);
      installedCache = null;
      catalogCache = null;
      if (mine.phase !== "running") return;
      if (code === 0 && (await up())) {
        endJob(mine);
        // Remembered: this is the model started with Archmarshal when Settings says Strata starts by itself.
        writeSettings({ ai: { strataModel: `${family}/${model}` } });
        return;
      }
      // (Exit 0 without a server: Strata got the files but has no engine for this computer; its last lines say so.)
      endJob(mine, mine.log.slice(-2).join(" ") || `Strata stopped (exit code ${code}).`);
    });
  }
}

/** Gets a build from Hugging Face (going on where it stopped) as the job every view shows, then starts it in Strata. */
async function getCustom(repo: string, file: string, size: number, label: string) {
  const data = await strataDataDir().catch(() => "");
  const dest = path.join(
    data ? path.join(data, "custom") : path.join(DATA, "strata-custom"),
    repo.replace("/", "__"),
    file,
  );
  const mine: Job = (live.job = {
    family: "",
    model: label,
    id: label,
    phase: "running",
    line: `Downloading ${file}…`,
    pct: 0,
    file,
    done: 0,
    total: size,
    rate: 0,
    nth: 1,
    log: [],
    error: "",
    started: Date.now(),
    proxied: true,
    hf: { repo, file, dest, size },
  });
  const ctrl = (live.abort = new AbortController());
  try {
    await getFile(repo, file, dest, {
      signal: ctrl.signal,
      limit: limitBytes,
      tell: (g) =>
        Object.assign(mine, {
          done: g.done,
          total: g.total || size,
          rate: g.rate,
          pct: g.total ? (g.done / g.total) * 100 : null,
        }),
    });
  } catch (e) {
    if (live.abort === ctrl) live.abort = undefined;
    // (Paused or cancelled: the route said so already. The partial file stays, to go on from.)
    if (mine.phase === "running") endJob(mine, errMsg(e));
    return;
  }
  if (live.abort === ctrl) live.abort = undefined;
  if (mine.phase !== "running") return;
  saveCustoms([...customs().filter((c) => c.label !== label), { label, repo, file, path: dest, size }]);
  installedCache = null;
  endJob(mine);
  launch("", label, true, label);
}

/** The model Strata has loaded or is starting now (asked without starting anything); empty: none. */
export async function strataNow(): Promise<string[]> {
  const job = live.job?.phase === "running" ? live.job : null;
  return job ? [job.id || job.model] : serving();
}
/** Why Strata's model can't be taken out now; "" when it can. */
export async function strataInUse(): Promise<string> {
  if (strataUpdate.running()) return "is being updated";
  if (live.job?.phase === "running") return "is just being started";
  return (await strataUse())?.busy || chatsAtWork() ? "is answering something" : "";
}
/** Stops the model Strata serves, and waits until it's out of memory. */
export async function stopStrata(): Promise<void> {
  const r = await stopServed();
  if (r.code !== 0 || (await up()))
    throw new Error((r.err || r.out).trim().slice(-300) || "Strata couldn't stop its model, so no other was loaded.");
}
/** Strata is answering right now (asked without starting anything). */
export const strataRunning = () => up();

/** The model is installed: starting it downloads nothing. */
async function isHere(family: string, model: string): Promise<boolean> {
  if (!family && customOf(model)) return fs.existsSync(customOf(model)!.path);
  for (const m of await installedModels()) {
    if (m.problem) continue;
    const s = await specOf(m.id);
    if (sameName(s.model, model) && (!family || sameName(s.family, family))) return true;
  }
  return false;
}
/** Starts the model last run here, if Strata is installed and serves nothing. For the start of Archmarshal. */
export async function ensureStrata() {
  if (strataUpdate.running()) return;
  const [family, model] = readSettings().ai.strataModel.split("/");
  // (One that was taken away since would be downloaded again, gigabytes nobody asked for.)
  if (
    !model ||
    !(await isHere(family, model)) ||
    !localPort() ||
    !strataBin() ||
    live.job?.phase === "running" ||
    (await up()) ||
    (await loadedLocal()).length
  )
    return;
  if (cardHeld()) return;
  console.log(`Strata is installed but serves nothing; starting ${model}.`);
  launch(family, model, false);
}

// ---- Every installed model in the chat's menu, started when it's asked ---------------------------------------------------

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The installed models' names, for the chat's model menu: as last known, at once (asked again in the background
 *  when that's a while ago; the first time, waited for a moment at most). A model is served under this same name. */
export async function strataInstalled(): Promise<string[]> {
  if (!localPort() || !strataBin()) return [];
  const fresh = installedModels().catch(() => [] as Installed[]);
  const list = installedCache?.models ?? (await Promise.race([fresh, pause(2500).then(() => [] as Installed[])]));
  return list.filter((m) => !m.problem).map((m) => m.id);
}

/** What Strata says it's doing (its /metrics): whether it's answering or has something waiting, and when it last
 *  answered anybody, whoever asked (this app's chats, code mode, the trip planner). null: it doesn't answer. */
async function strataUse(): Promise<{ busy: boolean; last: number } | null> {
  const m: any = await fetch(`${strataUrl()}/metrics`, { signal: AbortSignal.timeout(1500) }).then(
    (r) => (r.ok ? r.json() : null),
    () => null,
  );
  if (!m || typeof m !== "object") return null;
  return {
    busy: String(m.live?.state || "idle") !== "idle" || Number(m.live?.queued) > 0,
    last: Math.round(Number(m.requests?.[0]?.time) * 1000) || 0,
  };
}
/** A turn of one of this app's chats is under way with a Strata model (it may be between two requests). */
const chatsAtWork = () =>
  runStates().some(
    (r) => (r.state === "working" || r.state === "waiting") && (!r.model || r.model.startsWith("strata::")),
  );

/** Before a request to Strata: the model it's for is the one served, started first when it isn't (Strata serves one
 *  at a time: after it was stopped for being unused, or when another model was picked in a chat). A model that's
 *  answering somebody is let finish before it's replaced. Throws when it can't be started, or the start is cancelled. */
export async function strataReady(model: string, signal?: AbortSignal): Promise<void> {
  if (!localPort() || !strataBin()) return;
  const until = Date.now() + 20 * 60_000;
  let started: Job | null = null,
    anyModel = false;
  for (;;) {
    if (signal?.aborted) throw new Error("Stopped");
    if (Date.now() > until)
      throw new Error(`Strata didn't get to start ${model} in 20 minutes. Look at Settings → Local models → Strata.`);
    if (strataUpdate.running()) {
      await strataUpdate.settled(signal);
      continue;
    }
    if (live.job?.phase === "running") {
      await pause(1000);
      continue;
    }
    let names = await serving();
    if (!names.length && (await up())) names = await serving(6000);
    if (names.some((n: string) => sameName(n, model))) return;
    // (A game has the card: nothing is loaded beside it unless the person says so.)
    if (cardHeld() && !names.length) throw new Error(heldWords(model));
    // (Something else, another copy of Archmarshal say, is starting a model this very moment: it's waited for, and asked
    // if it's this one. Before, the chat failed with "A model is already running", 2026-12-14.)
    if (
      started &&
      !names.length &&
      started.error !== "Cancelled" &&
      /already running/i.test(`${started.error} ${started.log.join(" ")}`) &&
      Date.now() - started.started < 5 * 60_000
    ) {
      await pause(2000);
      continue;
    }
    if (started && !(anyModel && names.length))
      throw new Error(
        started.error === "Cancelled"
          ? `Starting ${model} was cancelled.`
          : `Strata couldn't start ${model}: ${started.error || "it stopped again"}. Look at Settings → Local models → Strata.`,
      );
    const known = (await installedModels()).find((m) => sameName(m.id, model) && !m.problem);
    // (A name from before, or a model started outside these settings: whatever is served answers.)
    if (names.length && !known) return;
    if (!known) {
      const [family, last] = readSettings().ai.strataModel.split("/");
      if (!last || !(await isHere(family, last)))
        throw new Error("Strata serves no model. Start one under Settings → Local models → Strata.");
      launch(family, last, false);
      anyModel = true;
    } else {
      if (names.length && (await strataUse())?.busy) {
        await pause(2000);
        continue;
      }
      const spec = await specOf(known.id);
      console.log(`Strata: starting ${known.id} for a chat${names.length ? ` (in place of ${names[0]})` : ""}.`);
      launch(spec.family, spec.model, names.length > 0, known.id);
    }
    started = live.job;
  }
}

// ---- Stopped when nobody uses it ------------------------------------------------------------------------------------------

/** `since`: when the model was last seen in use (or first seen running). Kept across this file being loaded again. */
const idle: { since: number; timer?: ReturnType<typeof setInterval> } = ((globalThis as any).__strataIdle ||= {
  since: 0,
});

/** When the running model will be stopped if nobody asks it anything until then (0: it won't be; nothing runs, or
 *  Settings says to keep it). "Use" is what Strata itself counts, so the trip planner's requests count like a chat's. */
async function stopsAt(): Promise<number> {
  const mins = readSettings().ai.strataIdle;
  if (!mins || !localPort() || strataUpdate.running() || live.job?.phase === "running") {
    idle.since = 0;
    return 0;
  }
  const use = await strataUse();
  if (!use) {
    idle.since = 0;
    return 0;
  }
  const now = Date.now();
  if (!idle.since || use.busy || chatsAtWork()) idle.since = now;
  idle.since = Math.max(idle.since, Math.min(now, use.last));
  return idle.since + mins * 60_000;
}
clearInterval(idle.timer);
idle.timer = setInterval(async () => {
  try {
    const at = await stopsAt();
    if (!at || Date.now() < at) return;
    // (Looked at once more: a request may have come this very moment.)
    if ((await strataUse())?.busy || chatsAtWork() || live.job?.phase === "running") return;
    console.log(
      `Strata: nobody used the model for ${readSettings().ai.strataIdle} min; stopping it (Settings → Local models → Strata).`,
    );
    idle.since = 0;
    await stopServed();
  } catch {
    /* looked at again in half a minute */
  }
}, 30_000);
idle.timer.unref();

// ---- Installing Strata itself -------------------------------------------------------------------------------------------

/** The install command Strata's README gives for this system (its Terminal: no administrator rights, in your own folder). */
const INSTALL_COMMAND =
  process.platform === "win32"
    ? "irm -TimeoutSec 120 https://github.com/Niko1221/Strata/releases/latest/download/install.ps1 | iex"
    : "curl -fsSL --connect-timeout 15 --max-time 120 https://github.com/Niko1221/Strata/releases/latest/download/install.sh -o install.sh && sh install.sh";
const install = { phase: "idle" as "idle" | "running" | "done" | "error", log: [] as string[], error: "", started: 0 };

/** Runs Strata's own Windows install command in the background (hidden window), keeping the last lines it prints. */
function installStrata() {
  if (install.phase === "running") return;
  Object.assign(install, { phase: "running", log: [], error: "", started: Date.now() });
  const child = spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", INSTALL_COMMAND],
    { windowsHide: true },
  );
  const keep = (chunk: Buffer) => {
    for (const line of chunk.toString("utf8").split(/\r?\n/))
      if (line.trim()) install.log.push(line.trim().slice(0, 300));
    install.log.splice(0, Math.max(0, install.log.length - 30));
  };
  child.stdout.on("data", keep);
  child.stderr.on("data", keep);
  child.on("error", (e) => {
    install.phase = "error";
    install.error = errMsg(e);
  });
  child.on("close", (code) => {
    if (install.phase !== "running") return;
    version = null;
    installedCache = null;
    catalogCache = null;
    dataDir = null;
    if (strataBin()) {
      install.phase = "done";
      return;
    }
    install.phase = "error";
    install.error =
      code === 0
        ? "The installer finished, but Strata wasn't found. Try the installer from its releases page."
        : install.log.slice(-1)[0] || `The installer stopped (exit code ${code}).`;
  });
}

// ---- Updating Strata ----------------------------------------------------------------------------------------------------
// Strata's own updater: it reads the signed feed of its latest release, puts a newer Terminal and engine beside the ones
// that are there, and switches only after they started. Models and settings are untouched.

/** What `update --check` says is newer: the Terminal ("build", what `--version` calls it) and the engines. */
export function strataNewer(report: any): string[] {
  const out: string[] = [];
  if (report?.control?.status === "available") out.push(`build ${report.control.offered}`);
  if (report?.engine?.status === "available") out.push(`engine ${report.engine.offered?.version}`);
  for (const s of Array.isArray(report?.shape_engines) ? report.shape_engines : [])
    if (s?.status === "available") out.push(`${s.title || s.shape} engine ${s.offered}`);
  return out;
}
/** "0.2.29 (build 0.1.78)", as `--version` says both. */
const fullVersion = async () => {
  const said = (await strata(["--version"], 15_000)).out;
  const own = said.match(/\d+\.\d+\.\d+/)?.[0] || "",
    build = said.match(/build ([\d.]+)/)?.[1];
  return own && build ? `${own} (build ${build})` : own;
};
/** Why an update's command failed, in Strata's words. */
const saidWrong = (d: any, r: { code: number; out: string; err: string }) =>
  String(
    d?.error?.message ||
      (Array.isArray(d?.results)
        ? d.results
            .filter((x: any) => x?.status === "failed")
            .map((x: any) => x.error)
            .join(" ")
        : "") ||
      r.err.trim().slice(-400) ||
      r.out.trim().slice(-400) ||
      `Strata stopped (exit code ${r.code}).`,
  );

/** `strata update`, telling each step; throws what went wrong. */
function runUpdate(tell: (step: string, pct: number | null) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawnStrata(["update", "--yes", "--output", "jsonl"]);
    let buffer = "",
      out = "",
      err = "",
      stuck: ReturnType<typeof setTimeout>;
    // (Its test start of a new version can take ten minutes on a slow virus scanner: stopped only after 20 of silence.)
    const alive = () => {
      clearTimeout(stuck);
      stuck = setTimeout(() => {
        err = "Strata's update said nothing for 20 minutes, so it was stopped.";
        killTree(child);
      }, 20 * 60_000);
    };
    alive();
    child.stdout?.on("data", (c: Buffer) => {
      alive();
      const text = c.toString("utf8");
      out = (out + text).slice(-20_000);
      const lines = (buffer + text).split(/\r?\n/);
      buffer = lines.pop()!;
      for (const line of lines) {
        const e = jsonOf(line);
        if (e?.event === "progress")
          tell(
            e.label ? `Downloading ${e.label}…` : "Downloading…",
            Number.isFinite(Number(e.percent)) ? Number(e.percent) : null,
          );
        else if (e?.event && e.message) tell(String(e.message), null);
      }
    });
    child.stderr?.on("data", (c: Buffer) => {
      alive();
      err = (err + c.toString("utf8")).slice(-4000);
    });
    child.on("error", (e) => {
      clearTimeout(stuck);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(stuck);
      const d = jsonOf(out);
      if (code === 0 && d?.ok !== false) return resolve();
      reject(new Error(saidWrong(d, { code: code ?? -1, out, err })));
    });
  });
}

export const strataUpdate = programUpdate({
  key: "strata",
  managed: () => !!strataBin() && !!localPort(),
  canRun: true,
  command: "strata update",
  installed: fullVersion,
  async versions() {
    const installed = await fullVersion(),
      r = await strata(["update", "--check", "--output", "json"], 90_000),
      d = jsonOf(r.out);
    if (!d?.ok) throw new Error(saidWrong(d, r));
    const newer = strataNewer(d);
    return { installed, latest: newer.join(", "), newer: newer.length > 0 };
  },
  async blocked() {
    if (install.phase === "running") return "Strata is being installed.";
    if (live.stopping) return "Strata is stopping its model. Try again in a moment.";
    const job = live.job;
    if (job?.phase === "running")
      return `Strata is ${job.file ? "downloading" : "starting"} ${jobName(job)}. Update when it's done, or cancel it.`;
    // (One started in a terminal or by Strata's own app: seen by its file growing, or its program running.)
    const file = downloadNow(await strataModelsDir(), 0)?.file;
    if (file && !(job?.phase === "paused" && job.file === file))
      return "Strata is downloading a model. Update when it's done.";
    if (await launchProcess()) return "Strata is getting or starting a model. Update when it's done.";
    if (chatsAtWork()) return "A chat is working with Strata. Update when it's done, or stop it.";
    if ((await strataUse())?.busy) return "Strata is answering a request. Update when it's done.";
    return "";
  },
  async update(tell) {
    // The model that's loaded is taken out for it, and started again afterwards, also when the update failed.
    const served = (await serving())[0] || "",
      spec = served ? await specOf(served) : null;
    if (served) {
      tell(`Stopping ${served}…`, null);
      await stopStrata();
    }
    try {
      tell("Updating…", null);
      await runUpdate(tell);
    } finally {
      version = null;
      installedCache = null;
      catalogCache = null;
      dataDir = null;
      ctxPlans.clear();
      if (spec && !cardHeld()) launch(spec.family, spec.model, false, served);
    }
  },
});

// ---- Taking a model away ---------------------------------------------------------------------------------------------------

/** Every path a run config names inside Strata's data folder — the model's files and its pack. A config can point at a
 *  file another model's config points at too (and at files nowhere near the model: the engine under components, the
 *  terminal), so only paths inside the data folder are the model's own to take. */
function configPaths(cfg: any, data: string): string[] {
  const under = (v: string) => v.toLowerCase().startsWith(data.toLowerCase() + path.sep);
  const found = new Set<string>();
  const walk = (v: any) => {
    if (typeof v === "string") {
      if (v && under(v)) found.add(path.normalize(v));
      return;
    }
    if (Array.isArray(v)) {
      v.forEach(walk);
      return;
    }
    if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(cfg);
  return [...found];
}

/** How much room a file or folder takes. */
function roomOf(p: string): number {
  let sum = 0;
  const look = (q: string) => {
    let names: fs.Dirent[] = [];
    try {
      names = fs.readdirSync(q, { withFileTypes: true });
    } catch {
      return;
    }
    for (const n of names) {
      const full = path.join(q, n.name);
      if (n.isDirectory()) look(full);
      else {
        try {
          sum += fs.statSync(full).size;
        } catch {
          /* gone */
        }
      }
    }
  };
  try {
    const st = fs.statSync(p);
    if (!st.isDirectory()) return st.size;
  } catch {
    return 0;
  }
  look(p);
  return sum;
}

// ---- What it's doing, said one way everywhere ---------------------------------------------------------------------------

/** The name a job's model goes by: the name Strata will serve it as (from the catalog when it was asked for by its size). */
const jobName = (job: Job) =>
  job.id ||
  catalogCache?.models.find((m) => sameName(m.model, job.model) && (!job.family || m.family === job.family))?.id ||
  job.model;
/** The download of a job, as every view shows it: the whole model where the catalog knows its size, else this file. */
function downloadOf(job: Job | null): StrataDownload | null {
  if (!job || !job.file || (job.phase !== "running" && job.phase !== "paused")) return null;
  const whole = !!job.allTotal,
    done = whole ? job.allDone || 0 : job.done,
    total = whole ? job.allTotal! : job.total;
  const rate = job.phase === "running" ? job.rate : 0;
  return {
    model: jobName(job),
    file: job.file,
    nth: job.nth || 1,
    done,
    total,
    rate,
    left: rate > 0 ? Math.max(0, (total - done) / rate) : 0,
    limit: job.proxied ? limitBytes() : 0,
    paused: job.phase === "paused",
    whole,
  };
}
/** What Strata is doing, one answer for Settings, the model menu, the line above a chat's box and the chat's tools:
 *  off, downloading or starting a model (with how far), running one, stopping, or that the last start failed.
 *  "Running" means a model is loaded and answers; Strata's server is up a while before that (reading the model onto
 *  the card), which is "starting". */
export async function strataStatus(): Promise<StrataStatus> {
  const installed = !!strataBin(),
    managed = installed && !!localPort();
  const [names, h, use] = await Promise.all([serving(), health(), strataUse()]);
  if (names.length) live.lastServed = names[0];
  const job = live.job,
    recent = (j: Job) => Date.now() - (j.ended || j.started) < 30 * 60_000;
  let state: StrataState,
    model = "";
  if (live.stopping) {
    state = "stopping";
    model = names[0] || h?.model || live.lastServed || "";
  } else if (job?.phase === "running") {
    state = job.file ? "downloading" : "starting";
    model = jobName(job);
  } else if (job?.phase === "paused") {
    state = "paused";
    model = jobName(job);
  } else if (names.length) {
    state = "running";
    model = names[0];
  }
  // (Its server answers, the model isn't listed: being loaded, by a start made elsewhere. Or its list was slow for a
  // moment while it answers: then it says it's loaded.)
  else if (h) {
    state = h.loaded ? "running" : "starting";
    model = h.model || live.lastServed || "";
  } else if (use) {
    state = "starting";
    model = live.lastServed || "";
  } else if (job?.phase === "error" && job.error !== "Cancelled" && recent(job)) {
    state = "failed";
    model = jobName(job);
  } else state = installed || !localPort() ? "off" : "absent";
  const [lastFamily, lastModel] = readSettings().ai.strataModel.split("/");
  const last = lastModel
    ? installedCache?.models.find(
        (m) =>
          !m.problem &&
          catalogCache?.models.some(
            (c) => sameName(c.id, m.id) && sameName(c.model, lastModel) && (!lastFamily || c.family === lastFamily),
          ),
      )?.id || lastModel
    : "";
  return {
    state,
    model,
    installed,
    managed,
    last,
    serving: names,
    busy: !!use?.busy || (names.length > 0 && chatsAtWork()),
    stopsAt: state === "running" ? await stopsAt() : 0,
    ...(cardHeld() ? { game: { name: gameMode.name } } : {}),
    line: job?.phase === "running" ? job.line : "",
    started: job?.phase === "running" || job?.phase === "paused" ? job.started : 0,
    error: state === "failed" && job ? job.error : "",
    download: downloadOf(job),
    limit: limitBytes(),
  };
}

// ---- The routes -------------------------------------------------------------------------------------------------------

type Send = (status: number, body: unknown) => void;
/** /api/strata…: see the top of the file. `body` is the request's JSON (null for a GET). */
export async function handleStrata(method: string, p: string, body: any, send: Send) {
  if (method === "GET" && p === "/api/strata") {
    const installed = !!strataBin(),
      isUp = await up();
    const [ver, models, names, gpu, cat, context] = await Promise.all([
      installed ? strataVersion() : "",
      installedModels(),
      isUp ? serving() : [],
      gpuInfo(),
      installed ? catalog() : { models: [] as CatalogModel[], whole: false },
      isUp ? servedContext() : 0,
    ]);
    const have = new Set(models.map((m) => m.id.toLowerCase())),
      job = live.job;
    return send(200, {
      installed,
      version: ver,
      running: isUp,
      serving: names,
      url: strataUrl(),
      managed: !!localPort(),
      gpu,
      // The context the running model has, and the one a model is started with (they differ after the setting changed).
      context,
      wanted: strataContext(),
      models: [
        ...(await Promise.all(models.map(async (m) => ({ ...m, ...(await specOf(m.id)), custom: !!customOf(m.id) })))),
        // (Builds got from Hugging Face that Strata's own list doesn't name: they're here all the same.)
        ...customs()
          .filter((c) => !have.has(c.label.toLowerCase()) && fs.existsSync(c.path))
          .map((c) => ({
            id: c.label,
            problem: "",
            dir: path.dirname(c.path),
            family: "",
            model: c.label,
            custom: true,
          })),
      ],
      // Builds others made, to get from Hugging Face (uncensored ones of the family Strata runs).
      suggested: SUGGESTED,
      customs: customs().map((c) => ({ label: c.label, repo: c.repo, file: c.file })),
      // Strata's catalog for this computer; `whole` false: it couldn't be read, and only the Qwen4 builds are listed.
      catalog: cat.models.map((m) => ({ ...m, installed: m.installed || have.has(m.id.toLowerCase()) })),
      catalogWhole: cat.whole,
      last: readSettings().ai.strataModel,
      // When the model is stopped if it stays unused (0: it isn't), and after how many minutes that is.
      stopsAt: isUp ? await stopsAt() : 0,
      idle: readSettings().ai.strataIdle,
      job: job && (({ log, ...rest }) => ({ ...rest, log: log.slice(-6) }))(job),
      // What it's doing, as every other view says it (strataStatus).
      status: await strataStatus(),
      install: { ...install, command: INSTALL_COMMAND, canRun: process.platform === "win32" },
    });
  }
  if (method === "GET" && p === "/api/strata/update") return send(200, await strataUpdate.status());
  // The little that changes from second to second, for the line above a chat's message box while a model starts.
  if (method === "GET" && p === "/api/strata/now") {
    const status = await strataStatus(),
      job = live.job;
    return send(200, {
      ...status,
      running: status.state === "running",
      job: job && {
        family: job.family,
        model: job.model,
        id: job.id || "",
        phase: job.phase,
        line: job.line,
        pct: job.pct,
        downloading: !!job.file,
        error: job.error,
        started: job.started,
        // (The same figures the Settings page shows: the whole download where the catalog knows its size, else this file.)
        done: job.file ? (job.allTotal ? job.allDone || 0 : job.done) : 0,
        total: job.file ? job.allTotal || job.total : 0,
        rate: job.rate || 0,
      },
    });
  }
  if (method !== "POST") return send(404, { error: "Not found" });
  if (p === "/api/strata/update") {
    const why = await strataUpdate.start();
    return why ? send(409, { error: why }) : send(202, { ok: true });
  }
  if (p === "/api/strata/update/check") return send(200, await strataUpdate.status(true));
  if (strataUpdate.running() && p !== "/api/strata/context-plan")
    return send(409, { error: "Strata is being updated." });
  if (p === "/api/strata/install") {
    if (process.platform !== "win32") return send(400, { error: `Run this in a terminal: ${INSTALL_COMMAND}` });
    installStrata();
    return send(200, { ok: true });
  }
  // What a context size would mean for the next start (see contextPlan). Changes nothing.
  if (p === "/api/strata/context-plan") {
    const context = Math.round(Number(body?.context));
    if (!(context >= 4096 && context <= 8388608)) return send(400, { error: "A context size is 4k to 8192k tokens." });
    return send(200, { plan: localPort() ? await contextPlan(context) : null });
  }
  if (!strataBin()) return send(409, { error: "Strata isn't installed yet." });
  if (!localPort())
    return send(409, {
      error: "Strata's address in Settings is another computer: models are started and stopped there.",
    });
  // Paused: the download's program is ended, and the job stays, with how far it was. Strata keeps the finished pieces
  // beside the file (up to 16 pieces under way, about half a gigabyte, are fetched again), so Resume, which is Run
  // again, goes on from there.
  if (p === "/api/strata/pause") {
    if (live.job?.phase === "running" && live.job.hf && live.abort) {
      live.job.phase = "paused";
      live.job.rate = 0;
      live.job.ended = Date.now();
      live.abort.abort();
      return send(200, { ok: true });
    }
    if (live.job?.phase !== "running" || !live.child) return send(409, { error: "Nothing is downloading." });
    live.job.phase = "paused";
    live.job.rate = 0;
    live.job.ended = Date.now();
    killTree(live.child);
    live.child = null;
    return send(200, { ok: true });
  }
  if (p === "/api/strata/stop") {
    if (live.job?.phase === "paused") {
      endJob(live.job, "Cancelled");
      return send(200, { ok: true });
    }
    if (live.job?.phase === "running") endJob(live.job, "Cancelled");
    if (live.abort) {
      live.abort.abort();
      live.abort = undefined;
    }
    if (live.child) {
      killTree(live.child);
      live.child = null;
    }
    const r = await stopServed();
    return r.code === 0
      ? send(200, { ok: true })
      : send(500, { error: (r.err || r.out).trim().slice(-300) || "Strata couldn't stop it." });
  }
  // Taking a model away entirely: its run config and the settings beside it, and the files only it names (its config
  // says which; a file another installed model's config also names stays). Strata's own `models remove` only un-lists
  // a custom build and never touches files, so the rest is done here.
  // Builds others made: a repository's model files, with their sizes, and getting one (then it starts in Strata).
  if (p === "/api/strata/hf/list") {
    const repo = String(body?.repo || "")
      .trim()
      .replace(/^https?:\/\/huggingface\.co\//i, "")
      .replace(/\/+$/, "");
    try {
      const have = customs();
      return send(200, {
        repo,
        files: (await listRepo(repo)).map((f) => {
          const label = customLabel(repo, f.quant);
          return { ...f, label, here: have.some((c) => c.label === label && fs.existsSync(c.path)) };
        }),
      });
    } catch (e) {
      return send(400, { error: errMsg(e) });
    }
  }
  if (p === "/api/strata/hf/get") {
    const repo = String(body?.repo || ""),
      file = String(body?.file || "");
    if (!REPO.test(repo)) return send(400, { error: "That isn't a Hugging Face repository." });
    if (live.job?.phase === "running")
      return send(409, { error: `Strata is busy with ${live.job.model}. Wait for it, or cancel it.` });
    let found;
    try {
      found = (await listRepo(repo)).find((f) => f.file === file);
    } catch (e) {
      return send(400, { error: errMsg(e) });
    }
    if (!found) return send(404, { error: `${file} isn't a model file of ${repo}.` });
    const label = customLabel(repo, found.quant);
    // (Got before: started, not downloaded again.)
    const had = customOf(label);
    if (had && fs.existsSync(had.path)) {
      launch("", label, true, label);
      return send(202, { ok: true, model: label });
    }
    void getCustom(repo, file, found.size, label);
    return send(202, { ok: true, model: label });
  }
  if (p === "/api/strata/remove") {
    const id = String(body?.id || "");
    // A build got from Hugging Face: Strata un-lists it, and its file goes (it's Archmarshal's own download).
    const custom = customOf(id);
    if (custom) {
      if (live.job?.phase === "running" || live.job?.phase === "paused")
        return send(409, {
          error: "Strata is getting or starting a model. Wait for it, or cancel it, then take this one away.",
        });
      if ((await serving()).some((n: string) => sameName(n, custom.label))) {
        if (chatsAtWork())
          return send(409, {
            error: `${custom.label} is the model answering one of your chats right now. Wait for the chat, or stop it, then take the model away.`,
          });
        await stopServed();
      }
      await strata(["models", "remove", custom.label], 30_000).catch(() => null);
      let bytes = 0;
      for (const f of [custom.path, `${custom.path}.part`]) {
        try {
          if (fs.existsSync(f)) {
            bytes += fs.statSync(f).size;
            fs.rmSync(f, { force: true });
          }
        } catch {
          /* already gone */
        }
      }
      saveCustoms(customs().filter((c) => c.label !== custom.label));
      installedCache = null;
      return send(200, { ok: true, gone: 1, bytes });
    }
    const known = (await installedModels()).find((m) => sameName(m.id, id));
    if (!known) return send(404, { error: "That model isn't installed in Strata." });
    if (live.job?.phase === "running" || live.job?.phase === "paused")
      return send(409, {
        error: "Strata is getting or starting a model. Wait for it, or cancel it, then take this one away.",
      });
    const data = await strataDataDir();
    if (!data || !known.dir)
      return send(409, {
        error:
          "Strata's folders couldn't be worked out, so its files can't be told apart from other models'. Nothing was removed.",
      });
    // What it serves now is stopped first: its files are open while it runs.
    if ((await serving()).some((n: string) => sameName(n, known.id))) {
      if (chatsAtWork())
        return send(409, {
          error: `${known.id} is the model answering one of your chats right now. Wait for the chat, or stop it, then take the model away.`,
        });
      const r = await stopServed();
      if (r.code !== 0)
        return send(500, {
          error: (r.err || r.out).trim().slice(-300) || "Strata couldn't stop the model, so it wasn't taken away.",
        });
    }
    const cfgFile = path.join(known.dir, `strata-${known.id}.json`);
    let cfg: any = null;
    try {
      cfg = JSON.parse(fs.readFileSync(cfgFile, "utf8"));
    } catch {
      /* unreadable: its files are found by its size's name alone */
    }
    // The files other installed models name stay: a config can point at a file another model uses too. (Windows file
    // names are told apart not by their letters: compared without them.)
    const key = (f: string) => path.normalize(f).toLowerCase(),
      kept = new Set<string>();
    for (const m of await installedModels()) {
      if (sameName(m.id, known.id)) continue;
      try {
        for (const f of configPaths(JSON.parse(fs.readFileSync(path.join(m.dir, `strata-${m.id}.json`), "utf8")), data))
          kept.add(key(f));
      } catch {
        /* can't be read: nothing of it is kept */
      }
    }
    const spec = await specOf(known.id),
      size = spec.model.toLowerCase();
    const doomed = (cfg ? configPaths(cfg, data) : []).filter((f) => !kept.has(key(f)));
    // Files of its size no config names (a download Strata laid out anew, say) go too: they are its own.
    try {
      const familyDir = path.join(data, "models", spec.family);
      for (const n of fs.readdirSync(familyDir)) {
        const f = path.join(familyDir, n);
        if (n.toLowerCase().includes(size) && !kept.has(key(f)) && !doomed.some((d) => key(d) === key(f)))
          doomed.push(f);
      }
    } catch {
      /* no such folder: nothing more to take */
    }
    let bytes = 0,
      gone = 0;
    // A file's marks beside it (that its download finished, that it was prepared) go with it.
    const take = (f: string) => {
      for (const target of [f, `${f}.done`, `${f}.prepared.json`, `${f}.part.chunks`]) {
        try {
          if (!fs.existsSync(target)) continue;
          bytes += roomOf(target);
          fs.rmSync(target, { recursive: true, force: true });
          gone++;
        } catch {
          /* already gone */
        }
      }
    };
    for (const f of doomed) take(f);
    // Its own settings beside it, the run config last: a removal that stopped short leaves it listed, and can be done again.
    for (const name of [
      `strata-${known.id}.json.bak`,
      `strata-${known.id}.log`,
      `strata-${known.id}.bat`,
      `strata-${known.id}.cmd`,
      `run-${known.id}.bat`,
      `strata-${known.id}.json`,
    ]) {
      try {
        const f = path.join(known.dir, name);
        if (fs.existsSync(f)) {
          bytes += roomOf(f);
          fs.rmSync(f);
          gone++;
        }
      } catch {
        /* already gone */
      }
    }
    installedCache = null;
    catalogCache = null;
    // The setting that starts it when Archmarshal starts, if it names this model: it can no longer be started.
    const [lastFamily, lastModel] = readSettings().ai.strataModel.split("/");
    if (lastFamily && lastModel && sameName(lastFamily, spec.family) && sameName(lastModel, spec.model))
      writeSettings({ ai: { strataModel: "" } });
    return send(200, { ok: true, gone, bytes });
  }
  // A model picked in a chat's menu that isn't the one running: Strata is started with it (in place of the one that
  // runs). 409 with `busy` when the running one is answering somebody; `force` switches all the same.
  if (p === "/api/strata/use") {
    const known = (await installedModels()).find((m) => sameName(m.id, String(body?.id || "")));
    if (!known) return send(404, { error: "That model isn't installed in Strata (anymore)." });
    if (known.problem) return send(400, { error: `Strata can't run ${known.id}: ${known.problem}` });
    const job = live.job;
    if (job?.phase === "running")
      return job.id && sameName(job.id, known.id)
        ? send(202, { ok: true })
        : send(409, { error: `Strata is busy with ${job.model}. Wait for it, or cancel it.` });
    const names = await serving();
    if (names.some((n: string) => sameName(n, known.id))) return send(200, { ok: true, running: true });
    if (names.length && body?.force !== true && ((await strataUse())?.busy || chatsAtWork()))
      return send(409, { error: "Strata is answering something right now.", busy: true });
    const spec = await specOf(known.id);
    launch(spec.family, spec.model, true, known.id);
    return send(202, { ok: true });
  }
  // Start, from the model menu's Strata heading: the model last run here (else the first installed one), when none runs.
  if (p === "/api/strata/start") {
    if (live.job?.phase === "running") return send(202, { ok: true, model: jobName(live.job) });
    if ((await serving()).length) return send(200, { ok: true, running: true });
    const [f, m] = readSettings().ai.strataModel.split("/");
    if (m && (await isHere(f, m))) {
      launch(f, m, false);
      return send(202, { ok: true, model: m });
    }
    const first = (await installedModels()).find((x) => !x.problem);
    if (!first) return send(409, { error: "Strata has no model yet. Get one under Settings → Local models → Strata." });
    const spec = await specOf(first.id);
    launch(spec.family, spec.model, false, first.id);
    return send(202, { ok: true, model: first.id });
  }
  // The model that runs now, started again (the "it may be stuck" hint of a chat, and the button in the settings): it
  // lays itself out anew on the memory that's free now. (Before the model's name is checked: this one is sent none.)
  if (p === "/api/strata/restart") {
    if (live.job?.phase === "running")
      return send(409, { error: `Strata is busy with ${live.job.model}. Wait for it, or cancel it.` });
    // (The one that runs, which another copy of Archmarshal or a terminal may have started; else the one last run here.)
    const runs = (await serving())[0],
      known = runs && (await installedModels()).find((x) => sameName(x.id, runs) && !x.problem);
    const [f, m] = known
      ? await specOf(known.id).then((x) => [x.family, x.model])
      : readSettings().ai.strataModel.split("/");
    if (!f || !m) return send(400, { error: "No Strata model was run here yet." });
    if (!known && !(await isHere(f, m)))
      return send(409, {
        error: `${m} isn't installed any more. Pick another model under Settings → Local models → Strata.`,
      });
    launch(f, m, true, runs, true);
    return send(202, { ok: true, model: m });
  }
  const family = String(body?.family || "").trim(),
    model = String(body?.model || "").trim();
  if (!WORD.test(model) || (family && !WORD.test(family)))
    return send(400, {
      error:
        "That isn't a model name. Strata's names look like Compact, Balanced or q2_0, with the family before it if several have that size.",
    });
  // What getting and running it would do: its full name, its size and what would be downloaded. Strata names the
  // models it has when the name is wrong.
  if (p === "/api/strata/plan") {
    const r = await strata([...launchArgs(family, model), "--plan", "--output", "json"], 90_000),
      d = jsonOf(r.out);
    if (!d?.ok)
      return send(400, {
        error: String(d?.error?.message || r.err.trim() || "Strata couldn't work that out.").slice(0, 900),
      });
    const plan = d.plan || {};
    return send(200, {
      family: String(plan.model?.family || family),
      model: String(plan.model?.model || model),
      title: String(plan.model?.title || model),
      sizeGb: Number(plan.model?.model_gb) || 0,
      download: String(plan.download?.text || ""),
      warnings: (Array.isArray(plan.warnings) ? plan.warnings : []).map(String).slice(0, 6),
    });
  }
  if (p === "/api/strata/run") {
    if (live.job?.phase === "running")
      return send(409, { error: `Strata is busy with ${live.job.model}. Wait for it, or cancel it.` });
    // (Resume of a build Archmarshal was getting itself: it goes on with the file.)
    const hf = live.job?.phase === "paused" ? live.job.hf : undefined;
    if (hf && sameName(live.job!.model, model)) {
      void getCustom(hf.repo, hf.file, hf.size, live.job!.model);
      return send(202, { ok: true });
    }
    // (Run was pressed while a game has the card: that is "Load anyway".)
    gameMode.anyway = true;
    launch(family, model, true);
    return send(202, { ok: true });
  }
  send(404, { error: "Not found" });
}
