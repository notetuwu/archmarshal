// How the person left the project's page (ProjectLayout), kept beside the project in a file of its own: saved often,
// it never races a chat being added to the project's own file.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { Project, ProjectLayout } from "../../shared/projects";
import { VIEWS, Bad } from "./common";

export const viewFile = (id: string) => (/^[\w-]{6,40}$/.test(id) ? path.join(VIEWS, `${id}.json`) : null);
export function readLayout(id: string): ProjectLayout {
  const f = viewFile(id);
  try {
    const v = f ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}
/** Whether a value written as JSON stays under `max` characters. */
const fits = (v: unknown, max: number) => {
  try {
    return (JSON.stringify(v) ?? "").length <= max;
  } catch {
    return false;
  }
};
const width = (v: unknown) =>
  Number.isFinite(Number(v)) && Number(v) > 0 && Number(v) < 10_000 ? Math.round(Number(v)) : undefined;
export function writeLayout(p: Project, b: any): ProjectLayout {
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new Bad(400, "Say how the project's page was left.");
  const was = readLayout(p.id),
    now: ProjectLayout = { ...was };
  if (b.tiles !== undefined) {
    if (!fits(b.tiles, 40_000)) throw new Bad(400, "That layout is too big.");
    now.tiles = b.tiles;
  }
  if (b.front !== undefined) {
    if (typeof b.front !== "string" || b.front.length > 80) throw new Bad(400, "Which tab was in front: its key.");
    now.front = b.front;
  }
  // (Every chat's time is the later of the two: two pages of the same project don't take each other's back.)
  if (b.opened !== undefined || was.opened) {
    const chats = new Set(p.chats),
      opened: Record<string, number> = {};
    for (const src of [was.opened, b.opened]) {
      if (!src || typeof src !== "object") continue;
      for (const [id, at] of Object.entries(src)) {
        const t = Number(at);
        if (chats.has(id) && Number.isFinite(t) && t > 0) opened[id] = Math.max(t, opened[id] || 0);
      }
    }
    now.opened = opened;
  }
  if (b.files !== undefined) {
    if (!Array.isArray(b.files)) throw new Bad(400, "The files opened last are a list.");
    now.files = b.files
      .filter(
        (f: any) =>
          typeof f?.path === "string" &&
          f.path &&
          f.path.length <= 500 &&
          !f.path.includes("\0") &&
          Number.isFinite(Number(f.at)),
      )
      .slice(0, 20)
      .map((f: any) => ({ path: f.path, at: Number(f.at) }));
  }
  if (b.code !== undefined) {
    const c = b.code && typeof b.code === "object" ? b.code : {};
    if (c.panes !== undefined && !fits(c.panes, 40_000)) throw new Bad(400, "That layout is too big.");
    const sideW = width(c.sideW),
      chatW = width(c.chatW);
    now.code = {
      ...(c.panes !== undefined ? { panes: c.panes } : was.code?.panes !== undefined ? { panes: was.code.panes } : {}),
      ...(sideW ? { sideW } : {}),
      ...(chatW ? { chatW } : {}),
    };
  }
  if (b.left !== undefined && Number.isFinite(Number(b.left))) now.left = Number(b.left);
  now.at = Date.now();
  const f = viewFile(p.id);
  if (f) {
    fs.mkdirSync(VIEWS, { recursive: true });
    const tmp = `${f}.${crypto.randomBytes(4).toString("hex")}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(now));
    fs.renameSync(tmp, f);
  }
  return now;
}
