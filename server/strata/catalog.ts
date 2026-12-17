// The models Strata offers this computer: its own catalog, read from its Terminal's Python (or a few known builds).
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { compareVersions } from "../../shared/update";
import { jsonOf, strataBin } from "./cli";
import { cache } from "./state";

// ---- The models Strata offers ---------------------------------------------------------------------------------------------

/** One model of Strata's catalog. `sizeGb`: what is still to download for it (all of it while none is here). `fit`: Strata's own word for this computer ("fits", "tight", "slower", "disk"…). */
export interface CatalogModel {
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

/** The catalog (asked at most every 10 minutes, and again after a model was got). `whole`: it is Strata's own list. */
export async function catalog(): Promise<{ models: CatalogModel[]; whole: boolean }> {
  if (cache.catalog && Date.now() - cache.catalog.at < 10 * 60_000) return cache.catalog;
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
  cache.catalog = { at: Date.now(), models: models.length ? models : FALLBACK, whole: models.length > 0 };
  return cache.catalog;
}
/** How Strata names its installed models: the family's tag, then the size ("qwen4-35b-a3b-ud-q4_k_xl"). The first
 *  family, Qwen3.8-Flash-Next, has no tag ("q2_0"). For when the catalog can't be read. */
export const FAMILY_TAGS: [tag: string, family: string][] = [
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
