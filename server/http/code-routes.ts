// Code mode's routes (/api/code/…), terminals (/api/term/…) and skills (/api/skills/…).
import fs from "node:fs";
import { findModel } from "../ai";
import { handleSkills } from "../skills";
import { handleWorkspace, recentFolders } from "../code/workspace";
import { handleTerm } from "../term";
import { handleEditor } from "../code/editor";
import { handleExtras } from "../code/extras";
import { approve, harnessCommands, setMode } from "../code/harness";
import { findClaude } from "../claude";
import { type Req, type Res, body, json } from "./respond";

export async function codeRoutes(req: Req, res: Res, url: URL): Promise<boolean> {
  const { method } = req,
    p = url.pathname;
  // Code mode: whether it can be used, an answer to a step that asks, and the folder it works in.
  if (p === "/api/code" && method === "GET")
    return json(res, 200, { available: !!findClaude(), recent: recentFolders() });
  if (p === "/api/code/approve" && method === "POST") return json(res, 200, { ok: approve(await body(req)) });
  if (p === "/api/code/mode" && method === "POST") return json(res, 200, { ok: setMode(await body(req)) });
  if (p === "/api/code/keys" || p === "/api/code/lsp" || p.startsWith("/api/code/lsp/")) {
    if (
      await handleEditor(
        method || "GET",
        p,
        url.searchParams,
        method === "GET" || method === "DELETE" ? null : await body(req),
        (status, b) => json(res, status, b),
      )
    )
      return true;
  }
  if (p.startsWith("/api/code/x/")) {
    if (
      await handleExtras(
        method || "GET",
        p,
        url.searchParams,
        method === "GET" || method === "HEAD" ? null : await body(req),
        (status, b) => json(res, status, b),
      )
    )
      return true;
  }
  if (p.startsWith("/api/code/")) {
    if (
      await handleWorkspace(
        method || "GET",
        p,
        url.searchParams,
        method === "GET" ? null : await body(req),
        (status, b) => json(res, status, b),
        req,
        res,
      )
    )
      return true;
  }
  // Terminals (server/term/): the shells and the saved ones, the sessions, and starting and closing one. (The output
  // itself streams over the WebSocket below; this is the rest of it.)
  if (p === "/api/term" || p.startsWith("/api/term/")) {
    if (
      await handleTerm(
        method || "GET",
        p,
        url,
        method === "GET" || method === "DELETE" ? null : await body(req),
        (status, b) => json(res, status, b),
      )
    )
      return true;
  }
  // Skills (Settings → Skills): the ones here, what a GitHub repository offers, getting one, switching it on and off.
  if (p === "/api/skills" || p.startsWith("/api/skills/")) {
    await handleSkills(method || "GET", p, url.searchParams, method === "GET" ? null : await body(req), (status, b) =>
      json(res, status, b),
    );
    return true;
  }
  // The harness's own commands a chat in this folder can be sent ("/init", a skill of the person's): the message box lists them after "/".
  if (p === "/api/code/commands" && method === "GET") {
    const folder = url.searchParams.get("folder") || "",
      found = findModel(url.searchParams.get("model") || "");
    let dir = false;
    try {
      dir = !!folder && fs.statSync(folder).isDirectory();
    } catch {
      /* not there */
    }
    return json(res, 200, { commands: dir && found ? await harnessCommands(folder, found).catch(() => []) : [] });
  }
  return false;
}
