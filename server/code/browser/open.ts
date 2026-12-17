// Opening a page and saying how that went (its title, what the server answered, the console's errors).
import { type Browser, opened, sleep, short } from "./state";
import { send, settle } from "./protocol";
import { use } from "./session";
import { addressOf } from "./pages";

// ---- What it does ----------------------------------------------------------------------------------------------------

export const evaluate = async (b: Browser, expression: string, ms = 8000): Promise<any> => {
  const r = await send(b, "Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, ms);
  if (r.exceptionDetails)
    throw new Error(
      String(r.exceptionDetails.exception?.description || r.exceptionDetails.text || "The page's script failed").split(
        "\n",
      )[0],
    );
  return r.result?.value;
};
export const titleOf = (b: Browser) =>
  evaluate(b, "document.title", 3000).then(
    (t) => short(String(t || ""), 120),
    () => "",
  );
/** What went wrong on the page since it opened, as lines for the model ("" when nothing did). */
export function troubles(b: Browser, from = { errors: 0, failed: 0 }): string {
  const errors = b.errors.slice(from.errors),
    failed = b.failed.slice(from.failed),
    dialogs = b.dialogs.splice(0);
  return [
    errors.length
      ? `Console errors (${errors.length}):\n${errors
          .slice(0, 12)
          .map((e) => `- ${e}`)
          .join("\n")}${errors.length > 12 ? `\n- … and ${errors.length - 12} more (browser_console shows all)` : ""}`
      : "",
    failed.length
      ? `Requests that failed (${failed.length}):\n${failed
          .slice(0, 10)
          .map((e) => `- ${e}`)
          .join("\n")}${failed.length > 10 ? `\n- … and ${failed.length - 10} more` : ""}`
      : "",
    dialogs.length
      ? `The page put up ${dialogs.length === 1 ? "a message" : "messages"} (answered with OK):\n${dialogs.map((d) => `- ${d}`).join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export interface Opened {
  url: string;
  title: string;
  status: number;
  ms: number;
  loaded: boolean;
  why?: string;
  errors: string[];
  failed: string[];
}

export async function openIn(b: Browser, url: string): Promise<Opened> {
  const t0 = Date.now();
  b.errors = [];
  b.failed = [];
  b.dialogs = [];
  b.status = 0;
  b.doc = "";
  b.loading.clear();
  const loaded = new Promise<void>((r) => {
    b.onLoad = r;
  });
  const nav = await send(b, "Page.navigate", { url }, 15_000);
  let why = "";
  if (nav.errorText) {
    why = /CONNECTION_REFUSED/.test(nav.errorText)
      ? "nothing answers at that address (is the server started, and on that port?)"
      : /NAME_NOT_RESOLVED/.test(nav.errorText)
        ? "that name isn't known"
        : /FILE_NOT_FOUND/.test(nav.errorText)
          ? "there is no such file"
          : /ABORTED/.test(nav.errorText)
            ? ""
            : String(nav.errorText)
                .replace(/^net::ERR_/, "")
                .toLowerCase()
                .replace(/_/g, " ");
  }
  if (!why) {
    const late = await Promise.race([loaded.then(() => false), sleep(15_000).then(() => true)]);
    if (late) why = "it was still loading after 15 seconds (shown as far as it got)";
    await settle(b);
  }
  b.onLoad = null;
  const failedToLoad = !!why && !/still loading/.test(why);
  return {
    url: b.url || url,
    title: failedToLoad ? "" : await titleOf(b),
    status: b.status,
    ms: Date.now() - t0,
    loaded: !failedToLoad,
    ...(why ? { why } : {}),
    errors: [...b.errors],
    failed: [...b.failed],
  };
}

/** Opens a page and says how that went. */
export function open(chatId: string, said: string): Promise<string> {
  const url = addressOf(chatId, said);
  return use(chatId, true, async (b) => {
    const r = await openIn(b, url);
    if (r.loaded && r.status < 400)
      opened.set(chatId, [url, ...(opened.get(chatId) || []).filter((u) => u !== url)].slice(0, 8));
    if (!r.loaded) return `The page didn't open: ${r.why}.`;
    const bad = r.status >= 400;
    return [
      `Opened ${r.url}${r.title ? `: “${r.title}”` : ""}. ${bad ? `The server answered ${r.status} (an error page).` : r.status && !/^file:/i.test(r.url) ? `The server answered ${r.status}; it` : "It"}${bad ? "" : ` loaded in ${r.ms} ms${r.why ? ` (${r.why})` : ""}.`}`,
      troubles(b) || "No errors in its console, and no request failed.",
      "Take a picture with browser_screenshot to see it, or read it with browser_text.",
    ].join("\n");
  });
}
