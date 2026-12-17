// A chat's browser: got (started when needed), one call at a time, closed; and the pages it opened lately.
import { IDLE, BrowserSays, type Browser, browsers, starting, opened } from "./state";
import { end } from "./processes";
import { broken, BROKEN_FOR, cannot, start } from "./start";

/** The chat's browser, started if it isn't running. Each call sets its three idle minutes anew. */
async function get(chatId: string, make: boolean): Promise<Browser> {
  let b = browsers.get(chatId);
  if (!b || b.gone) {
    if (!make && broken && Date.now() - broken.at < BROKEN_FOR) throw cannot(broken.why);
    if (!make)
      throw new BrowserSays(
        'No page is open yet. Open one first with browser_open (for example browser_open {"url": "http://localhost:3000"}).',
      );
    let s = starting.get(chatId);
    if (!s) {
      s = start(chatId).finally(() => starting.delete(chatId));
      starting.set(chatId, s);
    }
    b = await s;
  }
  clearTimeout(b.idle);
  const mine = b;
  b.idle = setTimeout(() => end(mine), IDLE);
  b.idle.unref();
  return b;
}
/** Runs one call on the chat's browser, after the ones before it. */
export function use<T>(chatId: string, make: boolean, run: (b: Browser) => Promise<T>): Promise<T> {
  return get(chatId, make).then((b) => {
    const mine = b.line.then(() => run(b));
    b.line = mine.catch(() => {});
    return mine;
  });
}

/** Ends that chat's browser. */
export function closeBrowser(chatId: string): void {
  const b = browsers.get(chatId);
  if (b) end(b);
}

/** The pages this chat's browser opened lately (newest first, without duplicates), so the loop can check them after a round. */
export function pagesOf(chatId: string): string[] {
  return [...(opened.get(chatId) || [])];
}
