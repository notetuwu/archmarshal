// What Sharpen reads of a folder: its facts (name, package.json, top files), its rule files (CLAUDE.md, AGENTS.md) and
// its docs/, never what's kept from the model.
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_HIDE, type Project } from "../../shared/projects";
import { hidden, type Scope } from "../code/scope";

/** What a folder is, cheaply and in a few lines: its name, its package.json's name, scripts and main dependencies, or
 *  else the files at its top. "" when it isn't there. `name`: what it's called, when that isn't the folder's own name
 *  (a chat's separate copy of a project). */
export function folderFacts(folder: string, name = ""): string {
  let names: fs.Dirent[];
  try {
    names = fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    return "";
  }
  const lines = [`Folder: ${name || path.basename(folder) || folder}`];
  let pkg: any = null;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8"));
  } catch {
    /* none, or not JSON */
  }
  if (pkg && typeof pkg === "object") {
    const scripts = Object.keys(pkg.scripts || {}).slice(0, 12),
      deps = [...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.devDependencies || {})].slice(0, 14);
    lines.push(
      `package.json: ${typeof pkg.name === "string" ? `"${pkg.name}"` : "unnamed"}${typeof pkg.description === "string" && pkg.description ? ` (${pkg.description.slice(0, 140)})` : ""}`,
    );
    if (scripts.length) lines.push(`Scripts: ${scripts.join(", ")}`);
    if (deps.length) lines.push(`Uses: ${deps.join(", ")}`);
  }
  const top = names
    .filter((n) => !/^(\.git|node_modules|dist|build|\.next|target|__pycache__|\.venv)$/.test(n.name))
    .map((n) => (n.isDirectory() ? `${n.name}/` : n.name))
    .sort();
  lines.push(top.length ? `At its top: ${top.slice(0, 30).join(", ")}${top.length > 30 ? ", …" : ""}` : "It is empty.");
  return lines.join("\n").slice(0, 900);
}

// ---- What the message is about, read before it's rewritten --------------------------------------------------------
// The project's own rules (its CLAUDE.md, AGENTS.md), and what the message names: another project of the person's or a
// folder beside them ("archmarshal", "the planner"), and paths. So "reuse components from archmarshal where possible"
// can become "read archmarshal/docs/ui.md first; copy kit/kit.css unchanged". Only names and short texts: nothing is
// run, and what's kept from the model (a project's hidden files, keys) isn't read.

/** The files a folder's agents are told to follow, as the harnesses read them. */
const RULE_FILES = ["CLAUDE.md", "AGENTS.md"];
export const flat = (s: string) => s.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
export const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, "")}\n(…cut)` : s);

/** What's kept from the model in a folder: its project's patterns, or the usual ones. */
export function guardOf(folder: string, project?: Project | null): Scope {
  return { folder, extras: [], hide: project?.hide ?? DEFAULT_HIDE, roots: [folder] };
}
/** A folder's rule files, each cut to `most` characters. */
export function rulesOf(folder: string, guard: Scope, most: number): string {
  const out: string[] = [];
  for (const f of RULE_FILES) {
    const full = path.join(folder, f);
    if (hidden(guard, full)) continue;
    try {
      const t = flat(fs.readFileSync(full, "utf8")).trim();
      if (t) out.push(`Its ${f}:\n${cut(t, most)}`);
    } catch {
      /* none */
    }
  }
  return out.join("\n\n");
}
/** A folder's docs/ folder, by name (where a guide to read first usually is). */
export function docsOf(folder: string): string {
  try {
    const names = fs
      .readdirSync(path.join(folder, "docs"), { withFileTypes: true })
      .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
      .sort()
      .slice(0, 20);
    return names.length ? `In its docs/: ${names.join(", ")}` : "";
  } catch {
    return "";
  }
}
