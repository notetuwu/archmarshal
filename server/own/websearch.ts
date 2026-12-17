// Archmarshal's own tools: its web search engine (SearXNG in Docker, server/searxng/; Settings → Web search). How it
// stands, starting it, setting it up, stopping it. Setting up and starting are begun through searxng.ts as Settings
// begins them; this file only looks (and stops the container).
//
// One container, archmarshal-searxng, is shared by every copy of Archmarshal on this computer (and the apps that search
// through them). It is never remade from here: a container that is there, but that this copy didn't set up or that reads
// another folder's settings, is left as it is, and the answer says so (Settings → Web search is where the person deals
// with that). Docker itself is only ever installed by a set-up the person said yes to.
import type { Kind, OwnResult, OwnTool, Proposal } from "./tools";
import { Refused } from "./where";
import { describe, look, shared, NAME, engine, waitJob } from "./websearch-look";

const status: OwnTool = {
  name: "search_engine_status",
  label: ["Look at web search", "Looking at web search", "Looked at web search"],
  kinds: ["chat", "code", "talk"],
  risk: "reads",
  description:
    "How Archmarshal's web search engine stands (SearXNG in Docker, Settings → Web search): whether Docker is installed and running, whether SearXNG is set up here, running and answering searches, and what's under way.",
  parameters: { type: "object", properties: {} },
  run: async () => ({ text: describe(await look()) }),
};

const start: OwnTool = {
  name: "search_engine_start",
  label: ["Start web search", "Starting web search", "Started web search"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  description:
    "Starts the web search engine that is set up here and isn't running: Docker if it isn't running, then SearXNG's container. Nothing is downloaded or installed. The user is asked first.",
  parameters: { type: "object", properties: {} },
  run: async (_a, ctx): Promise<OwnResult | Proposal> => {
    const l = await look();
    if (l.busy) return { text: `Under way already: ${l.busy}` };
    if (l.container && !l.mine) throw new Refused(shared(l));
    if (!l.here)
      throw new Refused(
        l.container ? shared(l) : "Web search isn't set up here: search_engine_setup sets it up (the user is asked).",
      );
    if (l.docker === "missing")
      throw new Refused(
        "Docker isn't installed (any more), so SearXNG can't run: search_engine_setup sets it up again (the user is asked).",
      );
    if (l.docker === "ok" && !l.container)
      throw new Refused(
        `SearXNG's container (${NAME}) is gone: search_engine_setup makes it again, which downloads SearXNG (the user is asked).`,
      );
    if (l.answering) return { text: "Web search is running and answers searches already." };
    return {
      ask: `Start web search? ${l.docker === "stopped" ? "Archmarshal starts Docker Desktop first (in the background), then" : "Archmarshal starts"} SearXNG's container ${NAME}. Nothing is downloaded or installed.`,
      go: async () => {
        const now = await look();
        if (now.container && !now.mine) throw new Refused(shared(now));
        if (!now.here || (now.docker === "ok" && !now.container))
          throw new Refused("Things changed since the user was asked: nothing was started. Ask again.");
        engine.begin("start");
        return { text: `${await waitJob(ctx.signal)} ${describe(await look())}` };
      },
    };
  },
};

const setup: OwnTool = {
  name: "search_engine_setup",
  label: ["Set up web search", "Setting up web search", "Set up web search"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  description:
    "Sets up Archmarshal's web search engine as Settings → Web search does: installs Docker Desktop if it's missing (Windows asks for permission), downloads SearXNG (about 200 MB) and runs it in Docker where only this computer reaches it. It runs in the background for a few minutes. The user is asked first, with what it would install and download. A SearXNG container that is there already is never made again.",
  parameters: { type: "object", properties: {} },
  run: async (): Promise<OwnResult | Proposal> => {
    const l = await look();
    if (l.busy) return { text: `Under way already: ${l.busy}` };
    if (l.container && (!l.mine || !l.here)) throw new Refused(shared(l));
    if (l.here && l.container)
      return {
        text: l.answering
          ? "Web search is set up and answers searches."
          : "Web search is set up here; search_engine_start starts it.",
      };
    if (l.docker === "missing" && process.platform !== "win32")
      throw new Refused("Docker isn't installed: the user installs it (docker.com), then web search can be set up.");
    const first =
      l.docker === "missing"
        ? "installs Docker Desktop (with winget: Windows asks for permission, it takes a few minutes, and the computer may need a restart before Docker runs), then "
        : l.docker === "stopped"
          ? "starts Docker, then "
          : "";
    return {
      ask: `Set up web search on this computer? Archmarshal ${first}downloads SearXNG (about 200 MB) and runs it in Docker as the container ${NAME}, where only this computer reaches it; it starts again with Archmarshal.`,
      go: async () => {
        const now = await look();
        if (now.container)
          throw new Refused(now.mine && now.here ? "It's set up already: nothing more was done." : shared(now));
        if (now.docker !== l.docker)
          throw new Refused("Docker changed since the user was asked: nothing was done. Ask again.");
        engine.begin("install");
        return {
          text: "Setting up web search has begun, in the background (it takes a few minutes; Docker Desktop may ask for permission). search_engine_status shows how far it is, and so does Settings → Web search. Tell the user.",
        };
      },
    };
  },
};

const stop: OwnTool = {
  name: "search_engine_stop",
  label: ["Stop web search", "Stopping web search", "Stopped web search"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  description:
    "Stops the web search engine's container (SearXNG in Docker). Docker keeps running; nothing is removed. Searches through it stop until it's started again (an app that searches starts it again by itself). The user is asked first.",
  parameters: { type: "object", properties: {} },
  run: async (): Promise<OwnResult | Proposal> => {
    const l = await look();
    if (l.busy) throw new Refused(`Not now: something is under way (${l.busy}).`);
    if (l.docker !== "ok" || !l.container || l.container !== "running")
      return { text: "SearXNG isn't running: nothing to stop." };
    if (!l.mine || !l.here) throw new Refused(shared(l));
    return {
      ask: `Stop web search (SearXNG's container ${NAME} in Docker)? Searches through it stop working until it's started again: the chat's, the apps', and those of any other copy of Archmarshal on this computer that uses it. Docker keeps running, and nothing is removed.`,
      go: async () => {
        try {
          await engine.docker(["stop", NAME], 60_000);
        } catch (e) {
          throw new Refused(`It couldn't be stopped: ${(e as Error).message}`);
        }
        return {
          text: "Web search is stopped (its container is, Docker keeps running). search_engine_start starts it again; an app that searches through it starts it again by itself.",
        };
      },
    };
  },
};

export const webSearchTools: OwnTool[] = [status, start, setup, stop];

export function webSearchGuide(_kind: Kind): string {
  return "Its web search engine (SearXNG in Docker): how it stands (search_engine_status), start, set up or stop it (search_engine_start, search_engine_setup, search_engine_stop).";
}
export { engine } from "./websearch-look";
