// Which pages are the project's: the one its own start script serves (or its index.html), or those the builder opened.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { LoopRound } from "../../shared/loop";
import { KNOWN_LOCAL } from "../ai";
import { pagesOf as pagesOpened } from "../code/browser";
import { proxyPorts } from "../proxy";
import { ports } from "../share";
import { readChat, readSettings } from "../store";
import type { Entry } from "./base";
import { answers, command, freePort, LOCAL_URL } from "./command";

/** The ports of this computer that are never the project's: the model servers' (Strata, Ollama, the others on their
 *  usual ports, the ones added by hand) and Archmarshal's own (its API, the apps it shows). */
function notTheProjects(): Set<string> {
  const ai = readSettings().ai,
    list = new Set<string>([
      String(ports.api),
      ...[...proxyPorts()].map(String),
      ...(process.env.API_PORT ? [process.env.API_PORT] : []),
    ]);
  for (const u of [
    ai.strataUrl,
    ai.ollamaUrl,
    ...ai.servers.map((x) => x.baseUrl),
    ...KNOWN_LOCAL.map(([, , base]) => base),
  ]) {
    try {
      const at = new URL(u);
      list.add(at.port || (at.protocol === "https:" ? "443" : "80"));
    } catch {
      /* not an address */
    }
  }
  return list;
}

/** The pages the builder opened in its browser lately, and those on this computer that a command it ran in this round
 *  named, as far as they still answer: a few, the ones it opened itself first. Of the pages served on this computer
 *  only what was started during the round counts (a port something listened on before is another program's, the
 *  person's other projects among them), and never a model server's page or one of Archmarshal's own. */
export async function pagesOf(e: Entry, r: LoopRound): Promise<string[]> {
  const named: string[] = [],
    others = notTheProjects();
  for (const msg of readChat(e.chatId)?.messages || []) {
    if (msg.role !== "assistant" || msg.at < r.startedAt - 1000) continue;
    for (const p of msg.parts || []) {
      if (p.type !== "code" || /browser_/.test(p.tool)) continue;
      for (const u of `${p.command || ""}\n${(p.output || "").slice(0, 3000)}`.match(LOCAL_URL) || [])
        named.push(u.replace(/[.,;:!]+$/, ""));
    }
  }
  const up: string[] = [];
  for (const u of new Set([...pagesOpened(e.chatId), ...named.reverse()])) {
    if (up.length >= 3) break;
    let at: URL;
    try {
      at = new URL(u);
    } catch {
      continue;
    }
    // (A file of the copy: the browser itself refuses any other.)
    if (at.protocol === "file:") {
      up.push(u);
      continue;
    }
    if (!e.portsBefore || !at.port || e.portsBefore.has(at.port) || others.has(at.port)) continue;
    if (await answers(u)) up.push(u);
  }
  return up;
}

/** The project's own page, up for as long as `use` looks at it: served by its own start script (started here, on a
 *  port of its own where it takes one, and ended after), or its index.html opened as a file. `seen`: there was one;
 *  `script`: the script that was tried. */
export async function withPage(
  folder: string,
  pkg: any,
  signal: AbortSignal,
  use: (url: string, name: string) => Promise<void>,
): Promise<{ seen: boolean; script?: string }> {
  const script = ["start", "dev", "serve", "preview"].find((s) => typeof pkg?.scripts?.[s] === "string");
  const page = ["index.html", "public/index.html", "dist/index.html"].find((f) => fs.existsSync(path.join(folder, f)));
  if (script) {
    const port = await freePort(),
      ender = new AbortController();
    let said = "",
      ended = false,
      seen = "";
    const stop = () => ender.abort();
    signal.addEventListener("abort", stop, { once: true });
    void command(`npm run ${script}`, folder, 150_000, {
      env: { PORT: String(port), BROWSER: "none" },
      signal: ender.signal,
      said: (out) => {
        said =
          out
            .match(LOCAL_URL)
            ?.at(-1)
            ?.replace(/[.,;:!]+$/, "") || said;
      },
    }).then(() => {
      ended = true;
    });
    for (let i = 0; i < 40 && !seen && !ended && !signal.aborted; i++) {
      await new Promise((d) => setTimeout(d, 750));
      for (const u of [said, `http://127.0.0.1:${port}`]) if (u && !seen && (await answers(u))) seen = u;
    }
    try {
      if (seen && !signal.aborted) await use(seen, `“npm run ${script}”`);
    } finally {
      ender.abort();
      signal.removeEventListener("abort", stop);
    }
    if (seen) return { seen: true, script };
  }
  if (page && !signal.aborted) {
    await use(pathToFileURL(path.join(folder, page)).href, page);
    return { seen: true, script };
  }
  return { seen: false, script };
}
