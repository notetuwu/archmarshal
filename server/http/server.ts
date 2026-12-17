// The portal's HTTP server: who may ask what (the API, the MCP server of code chats, the built page), and the
// WebSockets for terminals, language servers and the page's own streams.
import http from "node:http";
import { handleMcp } from "../code/mcp";
import { lspUpgrade } from "../code/editor";
import { handleDrive } from "../drive/routes";
import { eventsUpgrade } from "../eventsSocket";
import { handleRemote, isLocalHost } from "../remote";
import { ports } from "../share";
import { handleDriveShares } from "../share/api";
import { termUpgrade } from "../term";
import { api } from "./api";
import { type Req, type Res, body, json, refused } from "./respond";
import { serveBuilt } from "./static";

/** The server, its requests and its WebSockets answered (`prod`: it serves the built page too). Not listening yet. */
export function makeServer(prod: boolean): http.Server {
  // (A request that can't be read, an address like "//" or a broken cookie, is refused: it must not end the program.)
  const server = http.createServer((req, res) => {
    answer(req, res, prod).catch((e) => {
      console.error("[request]", (e as Error).message);
      if (!res.headersSent) json(res, 400, { error: "That request can't be read." });
      else res.end();
    });
  });
  // A terminal's output streams over a WebSocket (server/term/), and so does what a language server says
  // (server/code/editor/): this computer only, as the API is.
  server.on("upgrade", (req, socket, head) => {
    let url: URL;
    try {
      url = new URL(req.url || "/", "http://localhost");
    } catch {
      socket.destroy();
      return;
    }
    // The page's long-lived streams, all on one socket (server/eventsSocket.ts): whoever may use the API, a paired phone
    // too, since each stream is asked again with this request's own headers and checked as any request is.
    if (url.pathname === "/api/events/ws") {
      if (refused(req)) socket.destroy();
      else eventsUpgrade(req, socket, head, ports.api);
    }
    // (Never from a phone: a terminal is this computer's whole shell.)
    else if (!isLocalHost(req)) socket.destroy();
    else if (url.pathname.startsWith("/api/term/ws") && !refused(req)) termUpgrade(req, socket, head, url);
    else if (url.pathname === "/api/code/lsp/ws" && !refused(req)) lspUpgrade(req, socket, head, url);
    else socket.destroy();
  });
  return server;
}

async function answer(req: Req, res: Res, prod: boolean) {
  const url = new URL(req.url || "/", "http://localhost");
  if (url.pathname.startsWith("/api/")) {
    // (Pairing a phone is answered before it's paired: remote.ts says what of it may come from where.)
    if (url.pathname.startsWith("/api/remote") && !(isLocalHost(req) && refused(req))) {
      try {
        if (await handleRemote(req, res, url.pathname, isLocalHost(req) && !refused(req), () => body(req))) return;
      } catch (e) {
        return json(res, 400, { error: (e as Error).message });
      }
    }
    if (refused(req)) return json(res, 403, { error: "This only answers on this computer." });
    // (Drive's files: its uploads are streamed, so it comes before anything reads the body.)
    if (url.pathname.startsWith("/api/drive/")) {
      await handleDrive(req, res, url, isLocalHost(req), () => body(req));
      return;
    }
    // Sharing Drive folders with other people (server/share/api/): the owner's own routes, behind the same
    // check as the rest of the API (this computer's page, or a paired phone).
    if (url.pathname === "/api/drive-shares" || url.pathname.startsWith("/api/drive-shares/")) {
      await handleDriveShares(req, res, url.pathname, isLocalHost(req), () => body(req));
      return;
    }
    try {
      await api(req, res, url);
    } catch (e) {
      if (!res.headersSent) json(res, 500, { error: (e as Error).message });
      else res.end();
    }
    return;
  }
  // The MCP server a project's code chat talks to the other chats through (server/code/mcp/): only the harness on
  // this computer, with its run's token.
  if (url.pathname.startsWith("/mcp/")) {
    if (refused(req) || !isLocalHost(req) || req.headers.origin) return json(res, 403, { error: "Not for you." });
    try {
      if (await handleMcp(req, res, url.pathname)) return;
    } catch (e) {
      if (!res.headersSent) json(res, 500, { error: (e as Error).message });
      else res.end();
      return;
    }
    return json(res, 404, { error: "No such token." });
  }
  // While developing, Vite serves the page (and passes /api on to this server); once built, it's served from here.
  if (prod) return serveBuilt(url.pathname, res);
  res
    .writeHead(404, { "Content-Type": "text/plain" })
    .end("This is the API. The page is served by Vite while developing (npm run dev).");
}
