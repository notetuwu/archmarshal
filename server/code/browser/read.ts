// Reading the page without a picture: what's written on it, what its console said, and the window's size.
import { WIDTH, HEIGHT } from "./state";
import { send, settle } from "./protocol";
import { use } from "./session";
import { evaluate, titleOf } from "./open";

/** What's written on the page, as a reader would take it in: headings, links, buttons and fields marked. */
const READ = String.raw`(function (max) {
  const out = [];
  const hiddenEl = (el) => { const s = getComputedStyle(el); return s.display === "none" || s.visibility === "hidden" || el.getAttribute("aria-hidden") === "true"; };
  const one = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const walk = (node) => {
    if (node.nodeType === 3) { const t = node.nodeValue.replace(/\s+/g, " "); if (t.trim()) out.push(t); return; }
    if (node.nodeType !== 1) return;
    const tag = node.tagName;
    if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|svg|HEAD|IFRAME|CANVAS|VIDEO|AUDIO)$/.test(tag) || hiddenEl(node)) return;
    if (/^H[1-6]$/.test(tag)) { out.push("\n\n" + "#".repeat(Number(tag[1])) + " " + one(node.innerText) + "\n"); return; }
    if (tag === "A") { const t = one(node.innerText) || one(node.getAttribute("aria-label")) || (node.querySelector("img") ? "picture" : ""); if (t) out.push(" [link: " + t + "] "); return; }
    if (tag === "BUTTON" || node.getAttribute("role") === "button" || (tag === "INPUT" && /^(button|submit|reset)$/.test(node.type))) { out.push(" [button: " + (one(node.innerText || node.value) || one(node.getAttribute("aria-label")) || one(node.title) || "no words") + (node.disabled ? ", off" : "") + "] "); return; }
    if (tag === "INPUT" || tag === "TEXTAREA") {
      const name = one(node.placeholder) || one(node.getAttribute("aria-label")) || one(node.labels && node.labels[0] && node.labels[0].innerText) || node.name || node.id || node.type;
      if (node.type === "hidden") return;
      if (node.type === "checkbox" || node.type === "radio") out.push(" [" + node.type + ": " + name + (node.checked ? ", ticked" : "") + "] ");
      else out.push(" [field: " + name + (node.value && node.type !== "password" ? " = “" + one(node.value).slice(0, 80) + "”" : "") + "] ");
      return;
    }
    if (tag === "SELECT") { const o = node.options[node.selectedIndex]; out.push(" [choice: " + (one(node.getAttribute("aria-label")) || node.name || node.id || "") + " = “" + one(o && o.text) + "” of " + node.options.length + "] "); return; }
    if (tag === "IMG") { out.push(" [picture" + (one(node.alt) ? ": " + one(node.alt) : "") + (node.complete && !node.naturalWidth ? ", broken" : "") + "] "); return; }
    if (tag === "BR") { out.push("\n"); return; }
    const d = getComputedStyle(node).display, block = !/^inline/.test(d) && d !== "contents";
    if (block) out.push("\n");
    if (tag === "LI") out.push("- ");
    for (const c of node.childNodes) walk(c);
    if (node.shadowRoot) for (const c of node.shadowRoot.childNodes) walk(c);
    if (tag === "TD" || tag === "TH") out.push(" | ");
    if (block) out.push("\n");
  };
  if (document.body) walk(document.body);
  let text = out.join("").replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const all = text.length;
  if (all > max) text = text.slice(0, max) + "\n… (" + (all - max) + " more characters: scroll isn't needed, this is the whole page's text cut short)";
  return text;
})`;
export function text(chatId: string): Promise<string> {
  return use(chatId, false, async (b) => {
    await settle(b, 2000);
    const said = String((await evaluate(b, `${READ}(6000)`)) || "");
    return `${await titleOf(b).then((t) => (t ? `“${t}” ` : ""))}(${b.url}):\n\n${said || "(Nothing is written on this page.)"}`;
  });
}

/** The console's errors and the failed requests since the page opened. */
export function consoleOf(chatId: string): Promise<string> {
  return use(chatId, false, async (b) => {
    await settle(b, 1500);
    const all = [
      b.errors.length ? `Console errors (${b.errors.length}):\n${b.errors.map((e) => `- ${e}`).join("\n")}` : "",
      b.failed.length ? `Requests that failed (${b.failed.length}):\n${b.failed.map((e) => `- ${e}`).join("\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    return all || `No errors in the console and no failed requests since ${b.url} opened.`;
  });
}

/** The window's size, for a look at the page as a phone or a small screen shows it. */
export function viewport(chatId: string, width: unknown, height: unknown): Promise<string> {
  const w = Math.round(Math.min(2560, Math.max(280, Number(width) || WIDTH))),
    h = Math.round(Math.min(2000, Math.max(300, Number(height) || HEIGHT)));
  return use(chatId, true, async (b) => {
    await send(b, "Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    b.width = w;
    b.height = h;
    await settle(b, 2500);
    const wide = await evaluate(b, "document.documentElement.scrollWidth - innerWidth", 3000).catch(() => 0);
    return `The window is now ${w}×${h} px${w <= 600 ? " (as on a phone)" : ""}.${Number(wide) > 1 ? ` At this width the page is ${wide} px wider than the window (it scrolls sideways).` : ""} Take a picture with browser_screenshot to see it.`;
  });
}
