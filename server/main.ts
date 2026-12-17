// The portal's server: its API, and for each added app a themed proxy its page is shown through, each on the first
// free port from where it starts looking. While developing (`npm run dev`, scripts/dev.mjs) Vite serves the page and
// passes /api on to this; `npm start` serves the built page from dist/ as well.
// What answers lies in server/http/ (the server, and the API's routes in groups); this starts it and what goes with it.
import { startAppsMarked } from "./apps/launch";
import { onShutdown, started } from "./desktop";
import { afterGame, firstLook, startGames } from "./games";
import { cardHeld } from "./gamestate";
import { makeServer } from "./http/server";
import { listenFree } from "./http/static";
import { startMaps } from "./maps";
import { ensureOllama } from "./ollama";
import { startProxies } from "./proxy";
import { startSearxngIfSetUp } from "./searxng";
import { ports } from "./share";
import { wireShareMail } from "./share/api";
import { closeFunnel, restoreFunnel } from "./share/funnel";
import { stopShareServer } from "./share/server";
import { ensureStrata } from "./strata";
import { DATA, readSettings } from "./store";

const PROD = process.argv.includes("--prod");

async function main() {
  const server = makeServer(PROD);
  try {
    ports.api = await listenFree(server, Number(process.env.PORT) || 8787);
  } catch (e) {
    console.error(`Could not start: ${(e as Error).message}`);
    process.exit(1);
  }
  // An update stops the server so the new version can take the port; the installed app notes where it runs and opens its window.
  // (And the public address of shared folders goes with it: server/share/funnel/.)
  onShutdown(async () => {
    await Promise.all([
      closeFunnel(),
      stopShareServer(),
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
    ]);
  });
  started(ports.api);
  // The apps' pages are shown through ports after the API's (or from APP_PORT), each started when first needed.
  startProxies(Number(process.env.APP_PORT) || ports.api + 1);
  // Apps marked to start with the portal, if they aren't running.
  startAppsMarked();
  // Sharing Drive folders: invites and sign-in codes go through Gmail when an account that can send is connected
  // (server/share/api/'s wireShareMail; the share server itself is started when a share is made or set up).
  wireShareMail();
  // Sharing was on before: the share server and its public address back, for guests. (A test copy has no such state of
  // its own and does nothing; paused, nothing is started.)
  setTimeout(() => void restoreFunnel(), 3000);
  // The local model programs Settings says start by themselves (Ollama; Strata with the model it ran last).
  // (Not onto the card while a game runs: Strata's comes after it, games/.)
  startGames();
  setTimeout(async () => {
    const auto = readSettings().ai.autoStart;
    if (auto.ollama) void ensureOllama();
    if (auto.strata) {
      await firstLook();
      if (cardHeld()) afterGame();
      else void ensureStrata();
    }
  }, 2500);
  // SearXNG set up here: have Docker and it running by the time an app searches.
  setTimeout(startSearxngIfSetUp, 4000);
  setTimeout(startMaps, 5000);
  console.log(`${PROD ? `Running at http://localhost:${ports.api}` : `API on port ${ports.api}`} (data in ${DATA})`);
}

main();
