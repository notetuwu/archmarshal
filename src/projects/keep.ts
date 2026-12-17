// How the person left a project's page (shared/projects.ts, ProjectLayout): the tiles and tabs with the one in front,
// when each chat was last in sight, the files opened last, and the code view's own open files and widths. Kept in the
// browser at once and on the server a moment later (and as the page goes away), so opening the project lands where it
// was left: after a reload, a restart, or in a browser whose storage doesn't have it (another address, another port).
import type { ProjectLayout } from "../../shared/projects";
import { api } from "../api";
import { kept } from "../code/files";

const LOCAL = (id: string) => `portal-pj-layout:${id}`;
/** What this page knows, by project (opening one again in the same page is then at once). */
const known = new Map<string, ProjectLayout>();
/** What's still to be sent, by project, and the timer that sends it. */
const pending = new Map<string, { patch: ProjectLayout; timer: number }>();

/** The later of each chat's times in two. */
const mergeOpened = (a?: Record<string, number>, b?: Record<string, number>) => {
  const all = { ...(a || {}) };
  for (const [id, at] of Object.entries(b || {})) all[id] = Math.max(at, all[id] || 0);
  return all;
};

/** What the browser had: this, or the tiles alone as they were kept before. */
function local(id: string): ProjectLayout | null {
  const l = kept.get<ProjectLayout | null>(LOCAL(id), null);
  if (l && typeof l === "object") return l;
  const tiles = kept.get<unknown>(`portal-pj-tiles:${id}`, null);
  return tiles ? { tiles, at: 0 } : null;
}

/** What's known already in this page (none: ask with loadLayout). */
export const knownLayout = (id: string) => known.get(id) || null;

/** The layout as last left: the browser's or the server's, whichever is newer (the chats' times from both). */
export async function loadLayout(id: string): Promise<ProjectLayout> {
  const mine = known.get(id) || local(id);
  // (The server is asked for a moment only: when it doesn't answer, the page opens with what the browser has.)
  const theirs = await Promise.race([
    api<ProjectLayout>(`/api/projects/${encodeURIComponent(id)}/view`).catch(() => null),
    new Promise<null>((done) => window.setTimeout(() => done(null), mine ? 1500 : 4000)),
  ]);
  const newer = theirs && (theirs.at || 0) > (mine?.at || 0) ? theirs : mine || theirs || {};
  const l = { ...newer, opened: mergeOpened(mine?.opened, theirs?.opened) };
  known.set(id, l);
  return l;
}

/** Changes the layout: kept in the browser now, and sent to the server a moment later (with whatever else changes
 *  meanwhile). */
export function saveLayout(id: string, patch: ProjectLayout) {
  const was = known.get(id) || {};
  const now: ProjectLayout = {
    ...was,
    ...patch,
    ...(patch.opened ? { opened: mergeOpened(was.opened, patch.opened) } : {}),
    at: Date.now(),
  };
  known.set(id, now);
  kept.set(LOCAL(id), now);
  const p = pending.get(id);
  const next = {
    ...(p?.patch || {}),
    ...patch,
    ...(patch.opened ? { opened: mergeOpened(p?.patch.opened, patch.opened) } : {}),
  };
  window.clearTimeout(p?.timer);
  pending.set(id, { patch: next, timer: window.setTimeout(() => flushLayout(id), 1500) });
}

/** Sends what's still to be sent at once; `leaving`: the page is going away, so the request outlives it. */
export function flushLayout(id: string, leaving = false) {
  const p = pending.get(id);
  if (!p) return;
  window.clearTimeout(p.timer);
  pending.delete(id);
  fetch(`/api/projects/${encodeURIComponent(id)}/view`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(p.patch),
    keepalive: leaving,
  }).catch(() => {
    /* the browser has it; the server gets it with the next change */
  });
}

/** The code view keeps its open files (by folder) and its widths in the browser: what it keeps now, to go with the layout. */
/** (Open files the browser doesn't have at all are left out: what the server has stays. All of them closed is null.) */
export const codeOf = (folder: string): NonNullable<ProjectLayout["code"]> => {
  const panes = kept.get<unknown>(`code-panes:${folder}`, undefined);
  return {
    ...(panes !== undefined ? { panes } : {}),
    sideW: kept.get<number | undefined>("code-side-w", undefined),
    chatW: kept.get<number | undefined>("code-chat-w", undefined),
  };
};

/** Gives the code view back what the server kept for it, where the browser doesn't have it: before the view starts. */
export function restoreCode(folder: string, l: ProjectLayout) {
  const has = (key: string) => {
    try {
      return localStorage.getItem(key) != null;
    } catch {
      return true;
    }
  };
  if (l.code?.panes && !has(`code-panes:${folder}`)) kept.set(`code-panes:${folder}`, l.code.panes);
  if (l.code?.sideW && !has("code-side-w")) kept.set("code-side-w", l.code.sideW);
  if (l.code?.chatW && !has("code-chat-w")) kept.set("code-chat-w", l.code.chatW);
}
