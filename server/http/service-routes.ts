// The routes handed on to the portal's parts: local model programs, map data, web search, projects, voice, loop,
// talk, games, runs, updates and the window.
import { readAhead } from "../chat";
import { handleOllama } from "../ollama";
import { handleMachines } from "../machines";
import { handleStrata } from "../strata";
import { handleProjects } from "../projects";
import { handleLoop } from "../loop";
import { handleLive } from "../live";
import { handleDesktop } from "../desktop";
import { handleUpdate } from "../update";
import { sharpen } from "../sharpen";
import { suggestNext } from "../suggest";
import { handleRuns } from "../runs";
import { handleTalk, talkLogged } from "../talk";
import { handleGames } from "../games";
import { isLocalHost } from "../remote";
import { handleSpeech } from "../speech";
import { handleVoice } from "../voice";
import { handleSearxng } from "../searxng";
import { handleMaps } from "../maps";
import { type Req, type Res, body, fromPage, json } from "./respond";

export async function serviceRoutes(req: Req, res: Res, url: URL): Promise<boolean> {
  const { method } = req,
    p = url.pathname;
  // Ollama (Settings → AI models): installed and running, installing it, its models, the library, downloads.
  if (p === "/api/ollama" || p.startsWith("/api/ollama/")) {
    await handleOllama(method || "GET", p, url.searchParams, method === "GET" ? null : await body(req), (status, b) =>
      json(res, status, b),
    );
    return true;
  }
  // Model servers on the person's other computers (Settings → Local models → Other computers): testing an address.
  if (p.startsWith("/api/machines/")) {
    await handleMachines(method || "GET", p, method === "GET" ? null : await body(req), (status, b) =>
      json(res, status, b),
    );
    return true;
  }
  // Strata (Settings → AI models): installed and serving, installing it, getting and running a model, stopping it.
  if (p === "/api/strata" || p.startsWith("/api/strata/")) {
    await handleStrata(method || "GET", p, method === "GET" ? null : await body(req), (status, b) =>
      json(res, status, b),
    );
    return true;
  }
  // Map data (Settings → Map data, server/maps/): the downloads, the areas kept offline, and the tiles the maps read.
  if (p === "/api/maps" || p.startsWith("/api/maps/")) {
    if (
      await handleMaps(
        req,
        res,
        p,
        url.searchParams,
        () => body(req),
        (status, b) => json(res, status, b),
      )
    )
      return true;
  }
  // SearXNG (Settings → Web search): how it stands, setting it up, starting it, taking it away.
  if (p === "/api/searxng" || p.startsWith("/api/searxng/")) {
    await handleSearxng(method || "GET", p, (status, b) => json(res, status, b));
    return true;
  }
  // Projects, and turns that run by themselves (shared/projects.ts).
  if (p === "/api/projects" || p.startsWith("/api/projects/")) {
    if (
      await handleProjects(
        method || "GET",
        p,
        method === "GET" || method === "DELETE" ? null : await body(req),
        (status, b) => json(res, status, b),
        { page: fromPage(req), query: url.searchParams },
      )
    )
      return true;
  }
  // Reading aloud: text turned into speech here (speech.ts).
  if (p.startsWith("/api/voice/") && (await handleSpeech(method || "GET", p, req, res))) return true;
  // Voice input: what's said into the microphone, turned into text here (voice.ts).
  if (p === "/api/voice" || p.startsWith("/api/voice/")) {
    if (await handleVoice(method || "GET", p, req, res)) return true;
  }
  // Keep going (shared/loop.ts), and Sharpen: a rough message made into a clear ask.
  if (p.startsWith("/api/loop/")) {
    if (await handleLoop(method || "GET", p, method === "GET" ? null : await body(req), req, res)) return true;
  }
  // What the person might write next, offered in the message box after an answer (suggest.ts).
  if (p === "/api/suggest" && method === "POST") {
    const gone = new AbortController();
    res.on("close", () => gone.abort());
    return json(res, 200, await suggestNext(await body(req), gone.signal));
  }
  if (p === "/api/sharpen" && method === "POST") {
    try {
      return json(res, 200, await sharpen(await body(req)));
    } catch (e) {
      return json(res, 502, { error: (e as Error).message });
    }
  }
  // The built copy rebuilding itself (live.ts).
  if (p === "/api/live" || p.startsWith("/api/live/")) {
    if (handleLive(method || "GET", p, (status, b) => json(res, status, b))) return true;
  }
  // The installed app: its updates (update.ts) and its window (desktop.ts).
  if (p === "/api/update" || p.startsWith("/api/update/")) {
    if (
      await handleUpdate(
        method || "GET",
        p,
        () => body(req),
        (status, b) => json(res, status, b),
      )
    )
      return true;
  }
  if (p === "/api/desktop" || p.startsWith("/api/desktop/")) {
    if (
      await handleDesktop(
        method || "GET",
        p,
        (status, b) => json(res, status, b),
        () => body(req),
        isLocalHost(req),
      )
    )
      return true;
  }
  if (method === "POST" && p === "/api/talk/log") {
    talkLogged(await body(req));
    return json(res, 200, { ok: true });
  }
  if (p === "/api/talk/warm" && method === "POST") return json(res, 200, await readAhead(await body(req)));
  if (
    await handleGames(
      method || "GET",
      p,
      () => body(req),
      (status, b) => json(res, status, b),
    )
  )
    return true;
  if (p.startsWith("/api/talk/") && handleTalk(method || "GET", p, (status, b) => json(res, status, b))) return true;
  if (p === "/api/runs" || p.startsWith("/api/runs/")) {
    if (await handleRuns(method || "GET", p, method === "POST" ? await body(req) : null, req, res)) return true;
  }
  return false;
}
