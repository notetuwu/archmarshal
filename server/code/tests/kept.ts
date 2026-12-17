// The runs of a project's tests, kept: in memory, and written a moment after they change to data/tests/<project>.json
// (the last runs, with their output's end).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { TestRun } from "../../../shared/tests";
import { DATA } from "../../store";

export type Reply = (status: number, body: unknown) => void;

export const DIR = path.join(DATA, "tests");
/** What's kept of a run's output: its end. */
export const KEEP = 200_000;
/** Runs kept per project. */
export const RUNS = 40;

export const fileOf = (id: string) => (/^[\w-]{6,40}$/.test(id) ? path.join(DIR, `${id}.json`) : null);
export const isDir = (p: string) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

export const kept = new Map<string, TestRun[]>();
export function runsOf(project: string): TestRun[] {
  let list = kept.get(project);
  if (list) return list;
  const f = fileOf(project);
  try {
    list = f ? JSON.parse(fs.readFileSync(f, "utf8")) : [];
  } catch {
    list = [];
  }
  if (!Array.isArray(list)) list = [];
  // (One that was running when the server stopped didn't finish.)
  for (const r of list)
    if (r.state === "running") {
      r.state = "stopped";
      r.note = "Archmarshal's server stopped while they ran.";
    }
  kept.set(project, list);
  return list;
}
export const writing = new Set<string>();
export function keep(project: string) {
  if (writing.has(project)) return;
  writing.add(project);
  // (Written a moment later, once: output comes in many small pieces.)
  setTimeout(() => {
    writing.delete(project);
    const f = fileOf(project),
      list = kept.get(project);
    if (!f || !list) return;
    try {
      fs.mkdirSync(DIR, { recursive: true });
      const tmp = `${f}.${crypto.randomBytes(4).toString("hex")}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(list.slice(-RUNS)));
      fs.renameSync(tmp, f);
    } catch {
      /* kept in memory all the same */
    }
  }, 400);
}
export const bare = (r: TestRun): TestRun => {
  const { output: _o, ...rest } = r;
  return rest;
};
