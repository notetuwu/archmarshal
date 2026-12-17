// A page checked in one go (opened, its errors, a picture), for the builder's rounds (server/loop/).
import { WIDTH, HEIGHT } from "./state";
import { send } from "./protocol";
import { use } from "./session";
import { addressOf } from "./pages";
import { openIn } from "./open";
import { shoot } from "./shot";
import { lookAt } from "./look";

/** Opens the URL in that chat's headless browser, waits for it to load, collects the console's errors and failed
 *  requests, takes a picture. `ok`: it loaded and the server didn't answer with an error (the console's errors and
 *  the failed requests are in `errors`, whatever `ok` says). `look`: what can be measured of how it looks (above). */
export async function pageCheck(
  chatId: string,
  url: string,
): Promise<{ ok: boolean; title: string; status: number; errors: string[]; png?: Buffer; look?: string }> {
  try {
    const address = addressOf(chatId, url);
    return await use(chatId, true, async (b) => {
      // (Always at the usual size, whatever the builder last set.)
      if (b.width !== WIDTH || b.height !== HEIGHT) {
        await send(b, "Emulation.setDeviceMetricsOverride", {
          width: WIDTH,
          height: HEIGHT,
          deviceScaleFactor: 1,
          mobile: false,
        });
        b.width = WIDTH;
        b.height = HEIGHT;
      }
      const r = await openIn(b, address);
      if (!r.loaded) return { ok: false, title: "", status: r.status, errors: [`The page didn't open: ${r.why}.`] };
      const errors = [...r.errors, ...r.failed.map((f) => `Request failed: ${f}`), ...(r.why ? [`It ${r.why}.`] : [])];
      const shot = await shoot(b, false).catch(() => null),
        seen = await lookAt(b).catch(() => "");
      return {
        ok: r.status < 400,
        title: r.title,
        status: r.status,
        errors,
        ...(shot ? { png: shot.png } : {}),
        ...(seen ? { look: seen } : {}),
      };
    });
  } catch (e) {
    return { ok: false, title: "", status: 0, errors: [(e as Error).message] };
  }
}
