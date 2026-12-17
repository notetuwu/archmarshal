// Starting a chat's browser: leftovers of a server that was cut off swept away first, and a start that keeps failing
// told plainly.
import fs from "node:fs";
import path from "node:path";
import { HOME, BrowserSays, type Browser, sleep } from "./state";
import { findBrowser, killTree, holdersOf, clear } from "./processes";
import { launch } from "./launch";

/** Browsers left behind by a server that was cut off (their folder says which server started them): asked to close
 *  over their own port, and their folders taken away. Once, before the first is started here. */
let swept: Promise<void> | null = null;
function sweep(): Promise<void> {
  return (swept ||= (async () => {
    let names: string[] = [];
    try {
      names = fs.readdirSync(HOME);
    } catch {
      return;
    }
    const left = names
      .map((name) => path.join(HOME, name))
      .filter((dir) => {
        try {
          const owner = Number(fs.readFileSync(path.join(dir, "owner"), "utf8"));
          if (owner && owner !== process.pid) {
            try {
              process.kill(owner, 0);
              return false;
            } catch {
              /* that server is gone */
            }
          }
        } catch {
          /* no owner written: left over */
        }
        return true;
      });
    // (One that never said its port, or lost the server that started it, is ended by its process id.)
    if (left.length) for (const pid of await holdersOf(left)) killTree(pid);
    await Promise.all(
      left.map(async (dir) => {
        try {
          const port = Number(fs.readFileSync(path.join(dir, "DevToolsActivePort"), "utf8").split("\n")[0]);
          const v: any = port
            ? await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) }).then((r) =>
                r.json(),
              )
            : null;
          if (v?.webSocketDebuggerUrl && /Edg|Chrome/i.test(String(v.Browser))) {
            const ws = new WebSocket(v.webSocketDebuggerUrl);
            await new Promise<void>((done) => {
              ws.onopen = () => {
                ws.send(JSON.stringify({ id: 1, method: "Browser.close" }));
                setTimeout(done, 500);
              };
              ws.onerror = () => done();
              setTimeout(done, 2000);
            });
            try {
              ws.close();
            } catch {
              /* gone */
            }
          }
        } catch {
          /* not running any more */
        }
        clear(dir);
      }),
    );
    await sleep(300);
  })());
}

/** Why the browser couldn't be started lately, and when: for a while after, a call is told so at once instead of
 *  waiting for it to fail again. */
export let broken: { why: string; at: number } | null = null;
export const BROKEN_FOR = 5 * 60_000;
/** What the model is told when there's no browser: plainly not its fault, and not to fight it. */
export const cannot = (why: string) =>
  new BrowserSays(
    `The browser can't be started here: ${why.replace(/^The /, "the ")} This is a fault on Archmarshal's side, not in your page or its server. Don't try again: another browser_open won't help, and don't end browser processes or delete their folders either. Check your work another way (fetch the page with curl and read its HTML, or run the project's build or tests), and tell the user that Archmarshal's browser didn't start.`,
  );

export async function start(chatId: string): Promise<Browser> {
  const bin = findBrowser();
  if (!bin) throw cannot("neither Microsoft Edge nor Google Chrome was found on this computer.");
  if (broken && Date.now() - broken.at < BROKEN_FOR)
    throw cannot(
      `${broken.why} (That was at ${new Date(broken.at).toLocaleTimeString("en-GB")}; it's tried again from ${new Date(broken.at + BROKEN_FOR).toLocaleTimeString("en-GB")}.)`,
    );
  await sweep();
  // (Twice, each time in a folder of its own: what went wrong the first time may not the second.)
  let why = "";
  for (let i = 0; i < 2; i++) {
    try {
      const b = await launch(chatId, bin);
      broken = null;
      return b;
    } catch (e) {
      why = (e as Error).message;
    }
  }
  broken = { why, at: Date.now() };
  throw cannot(why);
}
