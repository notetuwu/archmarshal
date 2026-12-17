// The projects' store: one file each in data/projects/, read, written whole, listed; and a new chat's colour.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { chatInfo } from "../store";
import type { Project } from "../../shared/projects";
import { DIR, Bad } from "./common";

export const fileOf = (id: string) => (/^[\w-]{6,40}$/.test(id) ? path.join(DIR, `${id}.json`) : null);

export function readProject(id: string): Project | null {
  const f = fileOf(String(id));
  try {
    const p = f ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
    return p && typeof p.folder === "string" && Array.isArray(p.chats) ? p : null;
  } catch {
    return null;
  }
}
export function writeProject(p: Project) {
  const f = fileOf(p.id);
  if (!f) return;
  fs.mkdirSync(DIR, { recursive: true });
  // (Written beside it, then put in its place: two chats starting at once never leave half a file.)
  const tmp = `${f}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(p, null, 2));
  fs.renameSync(tmp, f);
}
export function allProjects(): Project[] {
  let names: string[] = [];
  try {
    names = fs.readdirSync(DIR);
  } catch {
    /* none yet */
  }
  return names
    .filter((n) => n.endsWith(".json"))
    .flatMap((n) => {
      const p = readProject(n.slice(0, -5));
      return p ? [p] : [];
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}
export function need(id: string): Project {
  const p = readProject(id);
  if (!p) throw new Bad(404, "That project isn't there (anymore).");
  return p;
}

/** The colour of a project's next chat: the first of the eight no chat of it has (all taken: the one used least). */
export function nextColor(p: Project): number {
  const used = new Array(8).fill(0);
  for (const id of p.chats) {
    const c = chatInfo(id);
    if (c && typeof c.color === "number") used[((c.color % 8) + 8) % 8]++;
  }
  return used.indexOf(Math.min(...used));
}
