// Which pages the browser may open: an address on this computer or a file in the chat's folders, and a page that
// led elsewhere left again.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readChat } from "../../store";
import { isLocalUrl } from "../policy";
import { hidden, scopeOf } from "../scope";
import { BrowserSays, type Browser, short } from "./state";
import { send, settle } from "./protocol";

/** The address as the browser takes it, when it may be opened: a page on this computer, or a file in the chat's
 *  folders (a path is taken as a file there). Throws what the model is told otherwise. */
export function addressOf(chatId: string, said: string): string {
  let url = String(said || "").trim();
  if (!url) throw new BrowserSays("Say which page: its address, for example http://localhost:3000.");
  if (url === "about:blank") return url;
  const chat = readChat(chatId),
    folder = chat?.place?.path || chat?.code?.folder || "";
  const asFile = (file: string) => {
    if (!chat || !folder) throw new BrowserSays("This chat has no folder, so only pages at localhost can be opened.");
    const scope = scopeOf(chat, folder),
      full = path.resolve(folder, file);
    const inside = scope.roots.some((r) => {
      const rel = path.relative(path.resolve(r), full);
      return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
    });
    if (!inside) throw new BrowserSays(`Only files in this chat's folders can be opened, not ${full}.`);
    if (hidden(scope, full))
      throw new BrowserSays("That file is kept from you by the user's settings for this project.");
    if (!fs.existsSync(full)) throw new BrowserSays(`There is no file ${full}.`);
    return pathToFileURL(full).href;
  };
  if (/^file:/i.test(url)) {
    try {
      return asFile(fileURLToPath(url)) + (new URL(url).hash || "");
    } catch (e) {
      if (e instanceof BrowserSays) throw e;
      throw new BrowserSays(`That isn't a file address: ${short(url, 100)}`);
    }
  }
  // (A path: "index.html", "C:\…\page.html".)
  if (
    !/^[a-z][a-z0-9+.-]*:\/\//i.test(url) &&
    (/^[a-zA-Z]:[\\/]/.test(url) ||
      /^[.\\/]/.test(url) ||
      (/\.(html?|svg|pdf|png|jpe?g|gif|webp|txt|md)$/i.test(url) &&
        !/^(localhost|127\.|\[::1\])/i.test(url) &&
        !/:\d+/.test(url)))
  )
    return asFile(url);
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url) || /^(localhost|127\.\d+\.\d+\.\d+):\d+/i.test(url)) url = `http://${url}`;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new BrowserSays(`That isn't an address: ${short(said, 100)}`);
  }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || !isLocalUrl(u.href))
    throw new BrowserSays(
      `This browser only opens pages on this computer (http://localhost:…, http://127.0.0.1:…, or a file in this chat's folders), not ${u.host || u.protocol}. ${chat?.code?.allow === "loop" ? "Note what you needed from there with loop_note and go on without it." : "Tell the user if you need that page; they can open it themselves."}`,
    );
  return u.href;
}
const mayStay = (url: string) =>
  url === "about:blank" ||
  /^file:/i.test(url) ||
  (/^https?:/i.test(url) && isLocalUrl(url)) ||
  /^(chrome-error|data|blob):/i.test(url);

/** After a click or a key: a page that led away from this computer is left again. What to say of it ("" when it stayed). */
export async function stayed(b: Browser): Promise<string> {
  if (mayStay(b.url)) return "";
  const where = (() => {
    try {
      return new URL(b.url).host;
    } catch {
      return b.url;
    }
  })();
  await send(b, "Page.navigate", { url: "about:blank" }).catch(() => {});
  await settle(b, 1500);
  return `That led to ${where}, which isn't on this computer: the browser left it again and shows an empty page now. Open your page again with browser_open.`;
}
