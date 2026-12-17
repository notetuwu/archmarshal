// The settings tools' shared helpers, and what the browser keeps of the settings, as its page last said.
import { BROWSER_IDS } from "../../../shared/own-settings";

export const str = (description: string) => ({ type: "string", description });
export const text = (v: unknown, max = 200) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u0008\u000b-\u001f]+/g, " ")
        .trim()
        .slice(0, max)
    : typeof v === "number" || typeof v === "boolean"
      ? String(v)
      : "";

// ---- What the browser keeps, as its page last said ---------------------------------------------------------------

export const browser = new Map<string, Record<string, unknown>>();
let lastBrowser: Record<string, unknown> | null = null;
/** What a page sent with a turn (only the table's browser settings, plain values). */
export function noteBrowser(chatId: string, values: unknown) {
  if (!values || typeof values !== "object" || Array.isArray(values)) return;
  const clean: Record<string, unknown> = {};
  for (const id of BROWSER_IDS) {
    const v = (values as Record<string, unknown>)[id];
    if (
      typeof v === "boolean" ||
      (typeof v === "number" && Number.isFinite(v)) ||
      (typeof v === "string" && v.length <= 600)
    )
      clean[id] = v;
  }
  if (!Object.keys(clean).length) return;
  browser.set(chatId, clean);
  lastBrowser = clean;
  if (browser.size > 200) browser.delete(browser.keys().next().value!);
}
export const browserOf = (chatId: string) => browser.get(chatId) || lastBrowser;
