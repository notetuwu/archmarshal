// Ollama, managed from Settings → AI models: whether it's installed and running (an installed one that isn't running
// is started), installing it (on Windows, by running the command ollama.com gives), the graphics card, the models
// installed, models from ollama.com that fit this computer, a search of its library, downloading a model in the
// background with its progress, cancelling, and deleting one. This is the trip planner's local-model manager
// (its server/ai/ollama-start.ts, ollama-library.ts and routes/ollama.ts), moved here with little changed.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { lines } from "./ai";
import { programUpdate } from "./program-update";
import { runStates } from "./runs";
import { DATA, readSettings } from "./store";
import { compareVersions } from "../shared/update";

const url = () => readSettings().ai.ollamaUrl;
/** The address was pointed at another computer: nothing here installs, starts or sizes it for this graphics card. */
const remote = () => !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(url());
const UA = "portal (local model manager)";
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---- Installed, running, the graphics card --------------------------------------------------------------------------

/** How to start Ollama here: [command, args], or null if it isn't installed where Ollama puts itself. */
function ollamaLauncher(): [string, string[]] | null {
  const exists = (p: string) => {
    try {
      return fs.statSync(p).isFile() || fs.statSync(p).isDirectory();
    } catch {
      return false;
    }
  };
  if (process.platform === "win32") {
    for (const dir of [
      path.join(process.env.LOCALAPPDATA || "", "Programs", "Ollama"),
      path.join(process.env.ProgramFiles || "", "Ollama"),
    ]) {
      // The bare server first: it has no window at all. The tray app can pop one open, so it's only the fallback.
      if (exists(path.join(dir, "ollama.exe"))) return [path.join(dir, "ollama.exe"), ["serve"]];
      if (exists(path.join(dir, "ollama app.exe"))) return [path.join(dir, "ollama app.exe"), []];
    }
    return null;
  }
  if (process.platform === "darwin") {
    for (const app of ["/Applications/Ollama.app", path.join(os.homedir(), "Applications", "Ollama.app")])
      if (exists(app)) return ["open", ["-a", app]];
  }
  for (const dir of ["/usr/local/bin", "/usr/bin", "/opt/homebrew/bin", path.join(os.homedir(), ".local", "bin")]) {
    if (exists(path.join(dir, "ollama"))) return [path.join(dir, "ollama"), ["serve"]];
  }
  return null;
}
const ollamaInstalled = () => !!ollamaLauncher();
const running = () =>
  fetch(`${url()}/api/tags`, { signal: AbortSignal.timeout(800) }).then(
    (r) => r.ok,
    () => false,
  );

let starting: Promise<boolean> | null = null,
  lastTry = 0;
/** Makes sure Ollama answers: starts it if it's installed but not running (at most every 2 minutes). Waits up to ~15 s.
 *  By itself it is only started when Settings says so; `asked` is the person asking for it (Start, or a download). */
export function ensureOllama(asked = false): Promise<boolean> {
  // (While it's being updated nothing starts it: its files are being replaced.)
  if (ollamaUpdate.running()) return ollamaUpdate.settled().then(() => ensureOllama(asked));
  return startOllama(asked);
}
function startOllama(asked: boolean): Promise<boolean> {
  if (starting) return starting;
  starting = (async () => {
    if (await running()) return true;
    if (!asked && !readSettings().ai.autoStart.ollama) return false;
    // Only the default local address: another one may be another machine.
    const launcher = /^http:\/\/(127\.0\.0\.1|localhost):11434$/.test(url()) ? ollamaLauncher() : null;
    if (!launcher || (!asked && Date.now() - lastTry < 120_000)) return false;
    lastTry = Date.now();
    console.log("Ollama is installed but not running; starting it.");
    try {
      if (process.platform === "win32" && launcher[1][0] === "serve") {
        // Started by PowerShell with a hidden console, so the helpers Ollama starts don't each flash a console window.
        spawn(
          "powershell.exe",
          [
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            "Start-Process -FilePath $env:PORTAL_OLLAMA -ArgumentList 'serve' -WindowStyle Hidden",
          ],
          { stdio: "ignore", windowsHide: true, env: { ...process.env, PORTAL_OLLAMA: launcher[0] } },
        );
      } else spawn(launcher[0], launcher[1], { stdio: "ignore", detached: true, windowsHide: true }).unref();
    } catch {
      return false;
    }
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 500));
      if (await running()) return true;
    }
    return false;
  })().finally(() => {
    starting = null;
  });
  return starting;
}

export interface GpuInfo {
  name: string;
  memGb: number;
  unified?: boolean;
}
/** The graphics card and its memory (NVIDIA via nvidia-smi), or a Mac's shared memory; null if unknown. */
export function gpuInfo(): Promise<GpuInfo | null> {
  if (process.platform === "darwin" && process.arch === "arm64")
    return Promise.resolve({
      name: "Apple Silicon (shared memory)",
      memGb: Math.round(os.totalmem() / 1024 ** 3),
      unified: true,
    });
  return new Promise((resolve) => {
    execFile(
      "nvidia-smi",
      ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
      { timeout: 4000, windowsHide: true },
      (err, out) => {
        if (err) return resolve(null);
        const [name, mib] = String(out)
          .trim()
          .split("\n")[0]
          .split(",")
          .map((s) => s.trim());
        resolve(name && Number(mib) ? { name, memGb: Math.round(Number(mib) / 1024) } : null);
      },
    );
  });
}

// ---- The library on ollama.com (it has no API for this, so its pages are read; cached) ------------------------------------

interface LibraryModel {
  name: string;
  description: string;
  caps: string[];
  sizes: string[];
  downloads: number;
  context: string;
  updated: string;
  cloudOnly: boolean;
}
interface LibraryTag {
  name: string;
  sizeGb: number;
  context: string;
  inputs: string;
}
const TAG_FILE = path.join(DATA, "cache", "ollama-tags.json");
let tagCache: Record<string, { at: number; tags: LibraryTag[] }> | null = null;
const tagsKept = () =>
  (tagCache ||= (() => {
    try {
      return JSON.parse(fs.readFileSync(TAG_FILE, "utf8"));
    } catch {
      return {};
    }
  })());
const searchCache = new Map<string, { at: number; models: LibraryModel[] }>();

async function page(p: string) {
  const res = await fetch(`https://ollama.com${p}`, {
    headers: { "User-Agent": UA, Accept: "text/html" },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`ollama.com: HTTP ${res.status}`);
  return res.text();
}
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
const badge = (html: string, colour: string) =>
  [...html.matchAll(new RegExp(`<span\\s+class="[^"]*${colour}[^"]*">([^<]+)</span>`, "g"))].map((m) => m[1].trim());

function parseSearch(html: string): LibraryModel[] {
  return html
    .split(/<li\b/)
    .slice(1)
    .map((li) => {
      const name = li.match(/<a href="\/library\/([^"]+)"/)?.[1];
      if (!name) return null;
      const caps = badge(li, "text-indigo-600"),
        sizes = badge(li, "text-blue-600"),
        cloud = badge(li, "text-cyan-500").includes("cloud");
      return {
        name: decodeURIComponent(name),
        description: text(li.match(/<p class="[^"]*line-clamp[^"]*">(.*?)<\/p>/s)?.[1] || ""),
        caps,
        sizes,
        downloads: Number(li.match(/title="([\d,]+) downloads"/)?.[1].replace(/,/g, "") || 0),
        context: text(
          li.match(/title="Context window"[^>]*>(?:<svg.*?<\/svg>)?\s*<span[^>]*>([^<]*)<\/span>/s)?.[1] || "",
        ),
        updated: li.match(/title="Updated ([^"]+)"/)?.[1] || "",
        cloudOnly: cloud && !sizes.length,
      };
    })
    .filter((m): m is LibraryModel => !!m);
}

const toGb = (n: string, unit = "GB") => Number(n) * (unit === "MB" ? 1 / 1024 : unit === "TB" ? 1024 : 1);
const MLX = process.platform === "darwin" && process.arch === "arm64";
/** A tag's download size. A range ("19GB - 25GB") is the Mac build and the one Windows and Linux download: this computer's. */
function tagSize(info: string): number | null {
  const range = info.match(/([\d.]+)\s*(GB|MB|TB)?\s*[-–]\s*([\d.]+)\s*(GB|MB|TB)\b/);
  if (range) {
    const a = toGb(range[1], range[2] || range[4]),
      b = toGb(range[3], range[4]);
    return MLX ? Math.min(a, b) : Math.max(a, b);
  }
  const one = info.match(/([\d.]+)\s*(GB|MB|TB)\b/);
  return one ? toGb(one[1], one[2]) : null;
}
function parseTags(html: string, model: string): LibraryTag[] {
  const out = new Map<string, LibraryTag>();
  const re = new RegExp(`href="/library/(${model.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:[^"]+)"[^>]*>(.*?)</a>`, "gs");
  for (const m of html.matchAll(re)) {
    const info = text(m[2]),
      gb = tagSize(info);
    if (gb == null || out.has(m[1])) continue;
    out.set(m[1], {
      name: m[1],
      sizeGb: Math.round(gb * 10) / 10,
      context: info.match(/([\d.]+[KM]) context window/)?.[1] || "",
      inputs: info.match(/((?:Text|Image|Audio|Video)(?:, (?:Text|Image|Audio|Video))*) input/)?.[1] || "",
    });
  }
  return [...out.values()];
}

/** Models matching a search, optionally only those with a capability (tools, thinking, vision). Kept for 6 hours. */
async function searchLibrary(q = "", cap = ""): Promise<LibraryModel[]> {
  const key = `${q}|${cap}`,
    hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.models;
  const qs = new URLSearchParams({ ...(q ? { q } : {}), ...(cap ? { c: cap } : {}) });
  const pages = await Promise.all([1, 2].map((p) => page(`/search?${qs}${p > 1 ? `&p=${p}` : ""}`).catch(() => "")));
  const seen = new Set<string>();
  const models = pages.flatMap(parseSearch).filter((m) => !seen.has(m.name) && seen.add(m.name));
  if (!models.length && !pages.some(Boolean)) throw new Error("Couldn't reach ollama.com");
  searchCache.set(key, { at: Date.now(), models });
  return models;
}
/** A model's sizes and variants. Kept for a day. */
async function libraryTags(model: string): Promise<LibraryTag[]> {
  const kept = tagsKept(),
    hit = kept[model];
  if (hit && Date.now() - hit.at < 24 * 3600_000) return hit.tags;
  const tags = parseTags(await page(`/library/${encodeURIComponent(model)}/tags`), model);
  kept[model] = { at: Date.now(), tags };
  try {
    fs.mkdirSync(path.dirname(TAG_FILE), { recursive: true });
    fs.writeFileSync(TAG_FILE, JSON.stringify(kept));
  } catch {
    /* asked again next time */
  }
  return tags;
}
const mainTags = (tags: LibraryTag[]) =>
  tags.filter((t) => !/:latest$/.test(t.name) && !t.name.split(":")[1].includes("-"));
/** Room a model needs beyond its download: the context and the runtime. */
const headroomGb = (sizeGb: number) => Math.max(2.5, sizeGb * 0.15);

/** Current models that can use tools and fit this graphics memory, each in the biggest size that fits. The best few. */
async function recommend(memGb: number, unified = false, count = 4) {
  const usable = unified ? memGb * 0.65 : memGb;
  const models = (await searchLibrary("", "tools"))
    .filter((m) => !m.cloudOnly && m.sizes.length && !m.caps.includes("embedding"))
    .sort(
      (a, b) => Number(b.caps.includes("thinking")) - Number(a.caps.includes("thinking")) || b.downloads - a.downloads,
    )
    .slice(0, 10);
  const picks: {
    model: string;
    tag: string;
    sizeGb: number;
    context: string;
    caps: string[];
    description: string;
    downloads: number;
  }[] = [];
  for (const m of models) {
    const tags = await libraryTags(m.name).catch(() => [] as LibraryTag[]);
    const fits = mainTags(tags)
      .filter((t) => t.sizeGb + headroomGb(t.sizeGb) <= usable)
      .sort((a, b) => b.sizeGb - a.sizeGb);
    if (fits[0])
      picks.push({
        model: m.name,
        tag: fits[0].name,
        sizeGb: fits[0].sizeGb,
        context: fits[0].context,
        caps: m.caps,
        description: m.description,
        downloads: m.downloads,
      });
    if (picks.length >= count + 2) break;
  }
  return picks
    .sort((a, b) => Math.round(b.sizeGb / 4) - Math.round(a.sizeGb / 4) || b.downloads - a.downloads)
    .slice(0, count);
}

// ---- Downloads, installing Ollama itself, and the routes ------------------------------------------------------------

interface Pull {
  name: string;
  status: string;
  total: number;
  completed: number;
  error?: string;
  done: boolean;
  started: number;
  abort: AbortController;
}
const pulls = new Map<string, Pull>();
const ollama = async (p: string, init?: RequestInit, ms = 4000) => {
  const res = await fetch(`${url()}${p}`, { ...init, signal: init?.signal || AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`Ollama: ${(await res.text()).slice(0, 200)}`);
  return res;
};
/** Ollama's steps in plain words ("pulling 797b70c4edf8" is a download). */
const friendly = (status = "") =>
  /^pulling manifest/.test(status)
    ? "Getting ready…"
    : /^pulling /.test(status)
      ? "Downloading…"
      : /^verifying/.test(status)
        ? "Checking the download…"
        : /^(writing|removing)/.test(status)
          ? "Finishing…"
          : status === "success"
            ? "Installed"
            : status;
const pullView = (p: Pull) => ({
  name: p.name,
  status: p.status,
  total: p.total,
  completed: p.completed,
  error: p.error,
  done: p.done,
  started: p.started,
});

/** Downloads a model with Ollama, keeping its progress; it carries on when the settings are closed. */
async function pull(name: string) {
  const p: Pull = {
    name,
    status: "Starting…",
    total: 0,
    completed: 0,
    done: false,
    started: Date.now(),
    abort: new AbortController(),
  };
  pulls.set(name, p);
  try {
    const res = await ollama("/api/pull", {
      method: "POST",
      body: JSON.stringify({ model: name, stream: true }),
      signal: p.abort.signal,
    });
    for await (const line of lines(res)) {
      const ev = JSON.parse(line);
      if (ev.error) throw new Error(ev.error);
      p.status = friendly(ev.status) || p.status;
      if (ev.total) {
        p.total = ev.total;
        p.completed = ev.completed || 0;
      }
    }
    p.status = "Installed";
    p.completed = p.total;
  } catch (e) {
    p.error = p.abort.signal.aborted ? "Cancelled" : errMsg(e).replace(/^Ollama: /, "");
  } finally {
    p.done = true;
    setTimeout(() => {
      if (pulls.get(name) === p) pulls.delete(name);
    }, 10 * 60_000).unref();
  }
}

/** The install command ollama.com shows for this system. */
const INSTALL_COMMAND =
  process.platform === "win32"
    ? "irm https://ollama.com/install.ps1 | iex"
    : "curl -fsSL https://ollama.com/install.sh | sh";
const install = { phase: "idle" as "idle" | "running" | "done" | "error", log: [] as string[], error: "", started: 0 };

/** Runs Ollama's own Windows install command in the background (hidden window), keeping the last lines it prints. */
function installOllama() {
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
  child.on("close", async (code) => {
    if (install.phase !== "running") return;
    if (code === 0 && (ollamaInstalled() || (await ensureOllama(true)))) {
      await ensureOllama(true);
      install.phase = "done";
      return;
    }
    install.phase = "error";
    install.error =
      code === 0
        ? "The installer finished, but Ollama wasn't found. Try the download from ollama.com."
        : `The installer stopped (exit code ${code}).`;
  });
}

// ---- Updating Ollama ------------------------------------------------------------------------------------------------
// The same command that installs it: it downloads ollama.com's signed installer and runs it silently, which closes
// Ollama, puts the new version in place and starts it again. Models and settings are kept.

/** What an update reaches outside for; the tests put their own here. */
export const ollamaSystem = {
  launcher: ollamaLauncher,
  /** The version of the program on the disk (it answers this also when its server doesn't run). */
  programVersion: (): Promise<string> =>
    new Promise((resolve) => {
      const launcher = ollamaLauncher();
      if (!launcher) return resolve("");
      const exe =
        launcher[0] === "open"
          ? "/Applications/Ollama.app/Contents/Resources/ollama"
          : launcher[0].replace(/ollama app\.exe$/i, "ollama.exe");
      execFile(exe, ["--version"], { timeout: 10_000, windowsHide: true }, (_err, out, warn) => {
        const said = `${out}\n${warn}`;
        resolve(
          (said.match(/client version is (\d+\.\d+\.\d+)/) || said.match(/version is (\d+\.\d+\.\d+)/))?.[1] || "",
        );
      });
    }),
  /** Runs the install command in a hidden window, telling each line it prints; its exit code. */
  install: (onLine: (line: string) => void): Promise<number> =>
    new Promise((resolve, reject) => {
      // (PSModulePath from a newer PowerShell keeps Windows PowerShell from checking the installer's signature; the other
      // two would pin an old version or uninstall.)
      const env = Object.fromEntries(
        Object.entries(process.env).filter(([k]) => !/^(PSModulePath|OLLAMA_VERSION|OLLAMA_UNINSTALL)$/i.test(k)),
      );
      const child = spawn(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", INSTALL_COMMAND],
        { windowsHide: true, env },
      );
      const keep = (chunk: Buffer) => {
        for (const line of chunk.toString("utf8").split(/[\r\n]+/))
          if (line.trim() && !/^(#< CLIXML|<Objs)/.test(line)) onLine(line.trim());
      };
      const stuck = setTimeout(() => {
        child.kill();
        reject(new Error("The installer didn't finish in 30 minutes, so it was stopped."));
      }, 30 * 60_000);
      child.stdout.on("data", keep);
      child.stderr.on("data", keep);
      child.on("error", (e) => {
        clearTimeout(stuck);
        reject(e);
      });
      child.on("close", (code) => {
        clearTimeout(stuck);
        resolve(code ?? -1);
      });
    }),
};

async function latestOllama(): Promise<string> {
  const res = await fetch("https://api.github.com/repos/ollama/ollama/releases/latest", {
    headers: { "User-Agent": "local-model-manager", Accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`GitHub: HTTP ${res.status}`);
  const v = String(((await res.json()) as any)?.tag_name || "").replace(/^v/, "");
  if (!/^\d+\.\d+\.\d+$/.test(v)) throw new Error("GitHub didn't say which version is the latest.");
  return v;
}

const installedOllama = async () =>
  ((await running())
    ? String(
        (
          (await ollama("/api/version")
            .then((r) => r.json())
            .catch(() => ({}))) as any
        ).version || "",
      )
    : "") || ollamaSystem.programVersion();

/** A download of Ollama's that this server didn't start (its app, `ollama pull` in a terminal): a partial file of a
 *  model written in the last two minutes. */
function downloadingElsewhere(): boolean {
  const dir = path.join(process.env.OLLAMA_MODELS || path.join(os.homedir(), ".ollama", "models"), "blobs");
  try {
    return fs
      .readdirSync(dir)
      .some((n) => n.includes("-partial") && Date.now() - fs.statSync(path.join(dir, n)).mtimeMs < 120_000);
  } catch {
    return false;
  }
}

export const ollamaUpdate = programUpdate({
  key: "ollama",
  managed: () => !remote() && !!ollamaSystem.launcher(),
  canRun: process.platform === "win32",
  command: INSTALL_COMMAND,
  installed: installedOllama,
  async versions() {
    const [installed, latest] = await Promise.all([installedOllama(), latestOllama()]);
    if (!installed) throw new Error("Ollama didn't say which version it is.");
    return { installed, latest, newer: compareVersions(latest, installed) > 0 };
  },
  async blocked() {
    if (install.phase === "running") return "Ollama is being installed.";
    const pulling = [...pulls.values()].find((p) => !p.done);
    if (pulling) return `${pulling.name} is downloading. Update when it's done, or cancel it.`;
    if (downloadingElsewhere()) return "Ollama is downloading a model. Update when it's done.";
    if (
      runStates().some(
        (r) => (r.state === "working" || r.state === "waiting") && (!r.model || r.model.startsWith("ollama::")),
      )
    )
      return "A chat is working. Update when it's done, or stop it.";
    return "";
  },
  async update(tell) {
    const before = await installedOllama(),
      ran = await running();
    const want = await latestOllama().catch(() => "");
    const log: string[] = [];
    tell("Downloading the installer…", null);
    const code = await ollamaSystem.install((line) => {
      log.push(line.slice(0, 300));
      log.splice(0, Math.max(0, log.length - 30));
      const pct = line.match(/(\d{1,3}(?:\.\d+)?)\s?%/);
      tell(pct ? "Downloading the installer…" : line, pct ? Math.min(100, Number(pct[1])) : null);
    });
    if (code !== 0) throw new Error(log.slice(-3).join(" ") || `The installer stopped (exit code ${code}).`);
    const after = await ollamaSystem.programVersion();
    if (!after || (after === before && want && compareVersions(want, after) > 0))
      throw new Error(
        `The installer finished, but Ollama is still ${after || "not found"}. ${log.slice(-2).join(" ")}`.trim(),
      );
    // (The installer starts Ollama itself; one that ran before and hasn't come back in a while is started.)
    if (ran) {
      tell("Starting Ollama…", null);
      for (let i = 0; i < 20 && !(await running()); i++) await new Promise((r) => setTimeout(r, 500));
      if (!(await running()) && !(await startOllama(true)))
        throw new Error(`Ollama was updated to ${after}, but didn't start again. Start it above.`);
    }
  },
});

type Send = (status: number, body: unknown) => void;
/** /api/ollama…: see the top of the file. `body` is the request's JSON (null for a GET). */
export async function handleOllama(method: string, p: string, query: URLSearchParams, body: any, send: Send) {
  const name = String(body?.name || "").trim();
  if (method === "GET" && p === "/api/ollama/update") return send(200, await ollamaUpdate.status());
  if (method === "POST" && p === "/api/ollama/update/check") return send(200, await ollamaUpdate.status(true));
  if (method === "POST" && p === "/api/ollama/update") {
    const why = await ollamaUpdate.start();
    return why ? send(409, { error: why }) : send(202, { ok: true });
  }
  if (method !== "GET" && ollamaUpdate.running()) return send(409, { error: "Ollama is being updated." });
  if (method === "GET" && p === "/api/ollama") {
    const far = remote();
    // (The page doesn't wait for an update: it only looks.)
    const up = far
      ? await fetch(`${url()}/api/tags`, { signal: AbortSignal.timeout(6000) }).then(
          (r) => r.ok,
          () => false,
        )
      : ollamaUpdate.running()
        ? await running()
        : await ensureOllama();
    const [version, tags, ps, gpu] = (await Promise.all([
      up
        ? ollama("/api/version")
            .then((r) => r.json())
            .then((j: any) => String(j.version || ""))
            .catch(() => "")
        : "",
      up
        ? ollama("/api/tags")
            .then((r) => r.json())
            .catch(() => ({ models: [] }))
        : { models: [] },
      up
        ? ollama("/api/ps")
            .then((r) => r.json())
            .catch(() => ({ models: [] }))
        : { models: [] },
      far ? null : gpuInfo(),
    ])) as [string, any, any, GpuInfo | null];
    const loaded = new Set((ps.models || []).map((m: any) => m.name));
    return send(200, {
      installed: far ? up : ollamaInstalled() || up,
      running: up,
      version,
      gpu,
      url: url(),
      remote: far,
      models: (tags.models || [])
        .map((m: any) => ({
          name: m.name,
          size: m.size,
          params: m.details?.parameter_size || "",
          quant: m.details?.quantization_level || "",
          loaded: loaded.has(m.name),
        }))
        .sort((a: any, b: any) => a.name.localeCompare(b.name)),
      pulls: [...pulls.values()].map(pullView),
      install: { ...install, command: INSTALL_COMMAND, canRun: process.platform === "win32" },
    });
  }
  if (p === "/api/ollama/install" && method === "POST") {
    if (remote()) return send(409, { error: "Ollama's address is another computer. Install Ollama there." });
    if (process.platform !== "win32") return send(400, { error: `Run this in a terminal: ${INSTALL_COMMAND}` });
    installOllama();
    return send(200, { ...install, command: INSTALL_COMMAND, canRun: true });
  }
  // Started by hand (for when Settings says it doesn't start by itself).
  if (p === "/api/ollama/start" && method === "POST") {
    if (remote()) return send(409, { error: "Ollama's address is another computer. Start Ollama there." });
    return (await ensureOllama(true))
      ? send(200, { ok: true })
      : send(409, {
          error: ollamaInstalled()
            ? "Ollama didn't answer after it was started. Try again in a moment."
            : "Ollama isn't installed here.",
        });
  }
  if (method === "GET" && p === "/api/ollama/library") {
    try {
      return send(
        200,
        await searchLibrary(
          String(query.get("q") || "").slice(0, 60),
          String(query.get("cap") || "").replace(/[^a-z]/g, ""),
        ),
      );
    } catch (e) {
      return send(502, { error: errMsg(e) });
    }
  }
  if (method === "GET" && p === "/api/ollama/tags") {
    const model = String(query.get("model") || "");
    if (!/^[\w.\-/]{1,80}$/.test(model)) return send(400, { error: "That isn't a model name." });
    try {
      return send(200, await libraryTags(model));
    } catch (e) {
      return send(502, { error: errMsg(e) });
    }
  }
  if (method === "GET" && p === "/api/ollama/recommend") {
    const gpu = remote() ? null : await gpuInfo();
    if (!gpu) return send(200, { gpu: null, models: [] });
    try {
      return send(200, { gpu, models: await recommend(gpu.memGb, gpu.unified) });
    } catch (e) {
      return send(502, { error: errMsg(e) });
    }
  }
  // Model names as Ollama writes them: "qwen3.5:9b", "library/model:tag", "hf.co/user/repo:Q4_K_M".
  if (!/^[\w.\-/:]{1,120}$/.test(name)) return send(400, { error: "That isn't a model name." });
  if (method === "POST" && p === "/api/ollama/pull") {
    if (!(await ensureOllama(true))) return send(409, { error: "Ollama isn't running. Install or start it first." });
    const now = pulls.get(name);
    if (!now || now.done) pull(name);
    return send(202, pullView(pulls.get(name)!));
  }
  if (method === "POST" && p === "/api/ollama/cancel") {
    pulls.get(name)?.abort.abort();
    return send(200, { ok: true });
  }
  if (method === "DELETE" && p === "/api/ollama/model") {
    try {
      await ollama("/api/delete", { method: "DELETE", body: JSON.stringify({ model: name }) }, 20000);
      return send(200, { ok: true });
    } catch (e) {
      return send(500, { error: errMsg(e) });
    }
  }
  send(404, { error: "Not found" });
}
