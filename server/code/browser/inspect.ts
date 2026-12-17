// How something on the page looks exactly: its computed styles and box, or the colour and what lies at a spot.
import zlib from "node:zlib";
import { BrowserSays } from "./state";
import { send, settle } from "./protocol";
import { use } from "./session";
import { evaluate } from "./open";

/** The styles and the box of what a selector names (a pseudo-element too: "dialog::backdrop"), or what lies at a spot
 *  of the window and the colour shown there. So a model can check a colour, a blur or what covers what by asking,
 *  rather than by reading the pixels of a picture itself. (Plain script in a string, as FIND.) */
const INSPECT = String.raw`(function (sel, x, y, extra) {
  const PROPS = ["display", "position", "z-index", "width", "height", "color", "background-color", "background-image", "opacity", "filter", "backdrop-filter", "overflow", "visibility", "font-size", "border-radius", "transform", "pointer-events"];
  const say = (el) => "<" + el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).slice(0, 4).join(".") : "") + ">";
  const styles = (el, pseudo) => {
    const s = getComputedStyle(el, pseudo || null), out = {};
    for (const p of PROPS.concat(extra)) {
      const v = s.getPropertyValue(p).trim();
      // (Only what says something: the usual values of a plain box are left out, unless asked for by name.)
      if (!extra.includes(p) && (v === "" || v === "none" || v === "auto" || v === "normal" || v === "visible" || v === "static" || v === "0px" || (p === "opacity" && v === "1") || (p === "background-color" && v === "rgba(0, 0, 0, 0)"))) continue;
      out[p] = v.length > 160 ? v.slice(0, 159) + "…" : v;
    }
    return out;
  };
  const box = (el) => { const r = el.getBoundingClientRect(); return Math.round(r.left) + "," + Math.round(r.top) + " " + Math.round(r.width) + "×" + Math.round(r.height); };
  if (sel) {
    const m = String(sel).match(/^(.*?)(::?(?:before|after|backdrop|placeholder|marker|selection|first-line|first-letter))$/);
    const base = m ? m[1] : sel, pseudo = m ? m[2] : "";
    let els;
    try { els = [...document.querySelectorAll(base)]; } catch (e) { return { error: "That isn't a selector the page understands: " + sel }; }
    if (!els.length) return { error: "Nothing on the page matches " + sel + "." };
    return { count: els.length, found: els.slice(0, 3).map((el) => ({ what: say(el) + pseudo, box: pseudo ? "" : box(el), styles: styles(el, pseudo) })) };
  }
  const stack = document.elementsFromPoint(x, y).slice(0, 6).map((el) => ({ what: say(el), box: box(el), styles: styles(el, "") }));
  return { stack, sx: scrollX, sy: scrollY };
})`;

/** The one pixel of a 1×1 PNG (Chrome's own: 8 bits, RGB or RGBA). With a single pixel every filter leaves the bytes
 *  as they are, so no filter needs undoing. */
function pixelOf(png: Buffer): string {
  let at = 8,
    kind = 2;
  const idat: Buffer[] = [];
  while (at < png.length) {
    const len = png.readUInt32BE(at),
      type = png.toString("ascii", at + 4, at + 8);
    if (type === "IHDR") kind = png[at + 8 + 9];
    if (type === "IDAT") idat.push(png.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const [r, g, b] = [raw[1], raw[2], raw[3]],
    a = kind === 6 ? raw[4] : 255;
  const hex = "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
  return `rgb(${r}, ${g}, ${b})${a < 255 ? ` alpha ${a}` : ""} (${hex})`;
}

/** What a selector names, or what lies at a spot of the window and what colour shows there. */
export function inspect(
  chatId: string,
  o: { selector?: unknown; x?: unknown; y?: unknown; props?: unknown },
): Promise<string> {
  const selector = String(o.selector || "").trim(),
    x = Number(o.x),
    y = Number(o.y);
  const props = (Array.isArray(o.props) ? o.props : [])
    .map((p) => String(p).trim())
    .filter((p) => /^(--)?[a-z][a-z0-9-]*$/i.test(p))
    .slice(0, 20);
  const spot = Number.isFinite(x) && Number.isFinite(y);
  if (!selector && !spot)
    throw new BrowserSays(
      'Say what to look at: {"selector": ".card"} (its styles and box) or {"x": 640, "y": 400} (what lies there and the colour shown).',
    );
  return use(chatId, false, async (b) => {
    await settle(b, 1500);
    const lines = (styles: Record<string, string>) =>
      Object.entries(styles)
        .map(([k, v]) => `    ${k}: ${v}`)
        .join("\n");
    if (selector) {
      const got = await evaluate(b, `${INSPECT}(${JSON.stringify(selector)}, 0, 0, ${JSON.stringify(props)})`);
      if (got?.error) return got.error;
      return [
        `${got.count} element${got.count === 1 ? " matches" : "s match"} ${selector}${got.count > 3 ? " (the first 3 shown)" : ""}:`,
        ...got.found.map(
          (f: any) =>
            `  ${f.what}${f.box ? ` at ${f.box} (x,y w×h, in the window)` : ""}\n${lines(f.styles) || "    (nothing but the usual values)"}`,
        ),
      ].join("\n");
    }
    const px = Math.round(Math.min(Math.max(x, 0), b.width - 1)),
      py = Math.round(Math.min(Math.max(y, 0), b.height - 1));
    const got = await evaluate(b, `${INSPECT}("", ${px}, ${py}, ${JSON.stringify(props)})`);
    let colour = "";
    try {
      const shot = await send(
        b,
        "Page.captureScreenshot",
        { format: "png", clip: { x: px + (got?.sx || 0), y: py + (got?.sy || 0), width: 1, height: 1, scale: 1 } },
        10_000,
      );
      colour = pixelOf(Buffer.from(shot.data, "base64"));
    } catch {
      colour = "(the colour couldn't be read)";
    }
    return [
      `At ${px},${py} the window shows ${colour}.`,
      "What lies there, topmost first:",
      ...(got?.stack || []).map(
        (f: any) => `  ${f.what} at ${f.box}\n${lines(f.styles) || "    (nothing but the usual values)"}`,
      ),
    ].join("\n");
  });
}
