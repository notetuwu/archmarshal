// Making a project on a folder (or from a code chat), changing what it keeps, and taking it away.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { readChat, readSettings, writeChat } from "../store";
import { usedFolder } from "../code/workspace";
import { testsOf } from "../code/tests";
import { officeOf } from "../../shared/office";
import type { Project } from "../../shared/projects";
import type { Chat } from "../../shared/types";
import { ALLOWS, Bad, isDir, fold } from "./common";
import { viewFile } from "./layout";
import { fileOf, readProject, writeProject, allProjects, need, nextColor } from "./store";

/** POST /api/projects: a folder becomes a project (the one there already is, when it has one); `fromChat`: with that
 *  code chat as its first chat. */
export function create(b: any): Project {
  const from = typeof b?.fromChat === "string" ? readChat(b.fromChat) : null;
  if (b?.fromChat && !from) throw new Bad(404, "That chat isn't there (anymore).");
  if (from?.project && readProject(from.project)) throw new Bad(409, "That chat is already in a project.");
  const raw = typeof b?.folder === "string" && b.folder.trim() ? b.folder : from?.code?.folder;
  if (typeof raw !== "string" || !path.isAbsolute(raw) || raw.includes("\0"))
    throw new Bad(
      400,
      from
        ? "That chat doesn't work in a folder. Say which folder the project is."
        : "Say which folder: its full path.",
    );
  const folder = path.resolve(raw);
  if (!isDir(folder)) throw new Bad(400, "That folder doesn't exist (anymore).");
  const now = Date.now(),
    s = readSettings();
  const p: Project = allProjects().find((x) => fold(x.folder) === fold(folder)) ?? {
    id: crypto.randomBytes(8).toString("hex"),
    name: (typeof b?.name === "string" && b.name.trim().slice(0, 80)) || path.basename(folder) || folder,
    folder,
    createdAt: now,
    updatedAt: now,
    chats: [],
    defaults: { model: s.ai.defaultModel || "", allow: from?.code?.allow ?? "ask" },
  };
  if (from) {
    Object.assign(from, {
      project: p.id,
      place: { kind: "folder", path: folder },
      color: nextColor(p),
      code: { ...from.code, folder, allow: from.code?.allow ?? p.defaults.allow },
    } satisfies Partial<Chat>);
    // (Another folder than it worked in: the harness's session doesn't go along.)
    if (from.code && b?.folder && from.code.session && fold(path.resolve(String(b.folder))) !== fold(folder))
      delete from.code.session;
    writeChat(from);
    p.chats = [from.id, ...p.chats.filter((id) => id !== from.id)];
  }
  p.updatedAt = now;
  writeProject(p);
  usedFolder(folder);
  return p;
}

/** For Archmarshal's own tools (own/projects.ts), which check the folder themselves first: every project, a new one
 *  on a folder that exists (the one there already is, when it has one), a new name. */
export const projectList = (): Project[] => allProjects();
export const makeProject = (folder: string, name: string): Project => create({ folder, name });
export const renameProject = (id: string, name: string): Project => patch(id, { name });
/** (own/chats.ts) A chat that works in a folder becomes a chat of the project on that folder, made when there's none:
 *  what the left bar's "Make it a project" does. */
export const chatToProject = (chatId: string): Project => create({ fromChat: chatId });

export function patch(id: string, b: any, page = false): Project {
  const p = need(id);
  // The project's tests: a command run as the person, so it's taken only from the project's page (code/tests.ts).
  if (b?.tests !== undefined) {
    if (!page) throw new Bad(403, "The test command is set on the project's page only.");
    const t = testsOf(b.tests);
    if (typeof t === "string") throw new Bad(400, t);
    if (t) p.tests = t;
    else delete p.tests;
  }
  if (typeof b?.name === "string" && b.name.trim()) p.name = b.name.trim().slice(0, 80);
  if (b?.defaults && typeof b.defaults === "object") {
    if (typeof b.defaults.model === "string") p.defaults.model = b.defaults.model.slice(0, 200);
    if (b.defaults.allow !== undefined) {
      if (!ALLOWS.includes(b.defaults.allow))
        throw new Bad(400, "That isn't one of the ways a chat may be allowed to work.");
      p.defaults.allow = b.defaults.allow;
    }
  }
  // The project's other folders: each one that exists, once, and none inside another (or the main one inside it).
  if (b?.folders !== undefined) {
    if (!Array.isArray(b.folders) || b.folders.length > 8)
      throw new Bad(400, "A project can have up to 8 more folders.");
    const all: { path: string; name?: string }[] = [];
    for (const f of b.folders) {
      const raw = typeof f === "string" ? f : f?.path;
      if (typeof raw !== "string" || !raw.trim() || raw.includes("\0") || !path.isAbsolute(raw))
        throw new Bad(400, "Say which folder: its full path.");
      const full = path.resolve(raw),
        name = typeof f?.name === "string" ? f.name.replace(/[\\/]/g, " ").trim().slice(0, 60) : "";
      if (!isDir(full)) throw new Bad(400, `${full} isn't a folder that exists.`);
      const within = (parent: string, child: string) => {
        const r = path.relative(parent, child);
        return !r || (!r.startsWith("..") && !path.isAbsolute(r));
      };
      for (const other of [p.folder, ...all.map((x) => x.path)])
        if (within(fold(other), fold(full)) || within(fold(full), fold(other)))
          throw new Bad(
            400,
            fold(other) === fold(full)
              ? `${full} is already one of the project's folders.`
              : `${full} and ${other} lie inside one another: a project's folders are separate ones.`,
          );
      all.push({ path: full, ...(name ? { name } : {}) });
    }
    if (all.length) p.folders = all;
    else delete p.folders;
  }
  // What's kept from the model (null: the usual list again).
  if (b?.hide === null) delete p.hide;
  else if (b?.hide !== undefined) {
    if (
      !Array.isArray(b.hide) ||
      b.hide.length > 60 ||
      b.hide.some(
        (h: unknown) => typeof h !== "string" || !h.trim() || h.length > 200 || h.includes("\0") || /[()]/.test(h),
      )
    )
      throw new Bad(
        400,
        "What's kept from the model is a list of up to 60 patterns like **/.env or data/backups/** (no brackets).",
      );
    p.hide = [...new Set((b.hide as string[]).map((h) => h.trim().replace(/\\/g, "/")))];
  }
  // Its office: the rooms, their looks, who sits where (null: one open office again).
  if (b?.office === null) delete p.office;
  else if (b?.office !== undefined) p.office = officeOf(b.office, p.chats);
  if (typeof b?.instructions === "string") {
    if (b.instructions.trim()) p.instructions = b.instructions.slice(0, 20_000);
    else delete p.instructions;
  }
  p.updatedAt = Date.now();
  writeProject(p);
  return p;
}

/** The project goes; its chats stay as ordinary chats, working where they did. */
export function remove(id: string) {
  const p = need(id);
  for (const chatId of p.chats) {
    const c = readChat(chatId);
    if (!c || c.project !== p.id) continue;
    delete c.project;
    delete c.color;
    if (c.place?.kind === "folder") delete c.place;
    writeChat(c);
  }
  fs.rmSync(fileOf(p.id)!, { force: true });
  fs.rmSync(viewFile(p.id)!, { force: true });
  return { ok: true };
}
