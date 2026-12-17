// What can be measured of how a page looks, for a model that can't see pictures.
import type { Browser } from "./state";
import { settle } from "./protocol";
import { use } from "./session";
import { evaluate } from "./open";

/** What can be told about how the page looks without looking at it: its outline, its pictures, the colours of its
 *  main parts, and what's measurably wrong (parts wider than the window, text that's cut off or lies on other text,
 *  text too faint to read). For a model that can't see pictures, and as checks that aren't opinions. */
const LOOK = String.raw`(function () {
  const lines = [], vw = innerWidth, vh = innerHeight;
  const vis = (el) => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const s = getComputedStyle(el); return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05; };
  const one = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const name = (el) => el.tagName.toLowerCase() + (el.id ? "#" + el.id : el.classList && el.classList.length ? "." + [...el.classList].slice(0, 2).join(".") : "");
  const rgb = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c || ""); if (!m) return null; const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const hex = (c) => "#" + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  // The colour behind an element: its own background, or the first one behind it that isn't see-through (null: a picture).
  const behind = (el) => { let c = { r: 0, g: 0, b: 0, a: 0 }; const stack = []; for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage && s.backgroundImage !== "none") return null; const bg = rgb(s.backgroundColor); if (bg && bg.a > 0) { stack.push(bg); if (bg.a >= 1) break; } } let base = { r: 255, g: 255, b: 255, a: 1 }; for (let i = stack.length - 1; i >= 0; i--) base = over(stack[i], base); return base; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

  const docH = Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0), docW = document.documentElement.scrollWidth;
  const bs = document.body ? getComputedStyle(document.body) : null, pageBg = document.body ? behind(document.body) : null;
  lines.push("Window " + vw + "×" + vh + " px; the page is " + docH + " px high" + (docH > vh + 2 ? " (" + (docH / vh).toFixed(1) + " windows)" : "") + "." + (bs ? " Background " + (pageBg ? hex(pageBg) : "a picture") + ", text " + (rgb(bs.color) ? hex(rgb(bs.color)) : bs.color) + ", " + one(bs.fontFamily.split(",")[0].replace(/["']/g, ""), 30) + " " + Math.round(parseFloat(bs.fontSize)) + " px." : ""));

  const heads = [...document.querySelectorAll("h1,h2,h3")].filter(vis).slice(0, 10).map((h) => h.tagName.toLowerCase() + " “" + one(h.innerText, 50) + "”");
  const count = (sel) => [...document.querySelectorAll(sel)].filter(vis).length;
  lines.push("On it: " + (heads.length ? "headings " + heads.join(", ") + "; " : "no headings; ") + count("a[href]") + " links, " + count("button,[role=button],input[type=submit],input[type=button]") + " buttons, " + count("input:not([type=hidden]):not([type=submit]):not([type=button]),textarea,select") + " fields.");

  const imgs = [...document.querySelectorAll("img")], broken = imgs.filter((i) => i.complete && !i.naturalWidth);
  if (imgs.length) lines.push("Pictures: " + imgs.length + (imgs.filter(vis).length ? " (" + imgs.filter(vis).slice(0, 5).map((i) => { const r = i.getBoundingClientRect(); return Math.round(r.width) + "×" + Math.round(r.height); }).join(", ") + (imgs.length > 5 ? ", …" : "") + " px)" : "") + (broken.length ? "; " + broken.length + " didn't load: " + broken.slice(0, 3).map((i) => one(i.getAttribute("src"), 50)).join(", ") : "") + ".");

  // The main parts: the page's landmarks, or what stands directly in it.
  let parts = [...document.querySelectorAll("header,nav,main,aside,footer,[role=banner],[role=navigation],[role=main]")].filter(vis);
  if (parts.length < 2 && document.body) { let top = document.body; while (top.children.length === 1 && vis(top.children[0])) top = top.children[0]; parts = [...top.children].filter(vis); }
  const blocks = parts.slice(0, 8).map((el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el), bg = behind(el), fg = rgb(s.color); return name(el) + " " + Math.round(r.width) + "×" + Math.round(r.height) + " at " + Math.round(r.left + scrollX) + "," + Math.round(r.top + scrollY) + " (" + (bg ? hex(bg) : "picture") + (fg ? ", text " + hex(fg) : "") + ")"; });
  if (blocks.length) lines.push("Main parts: " + blocks.join("; ") + (parts.length > 8 ? "; …" : "") + ".");

  const wrong = [];
  if (docW > vw + 1) {
    const wide = [...document.querySelectorAll("body *")].filter((el) => { if (!vis(el)) return false; const r = el.getBoundingClientRect(); return r.right > vw + 1 && r.width > 4 && getComputedStyle(el).position !== "fixed"; });
    const outer = wide.filter((el) => !wide.some((o) => o !== el && o.contains(el) === false && el.contains(o))).slice(0, 4);
    wrong.push("The page is " + (docW - vw) + " px wider than the window (it scrolls sideways)" + (outer.length ? ": " + outer.map((el) => name(el) + " reaches " + Math.round(el.getBoundingClientRect().right) + " px").join(", ") : "") + ".");
  }
  // Text: the elements that have words of their own.
  const texts = [];
  const tw = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  for (let n = tw.nextNode(); n && texts.length < 400; n = tw.nextNode()) { const el = n.parentElement; if (!el || seen.has(el) || !n.nodeValue.trim() || /^(SCRIPT|STYLE|NOSCRIPT|OPTION)$/.test(el.tagName)) continue; seen.add(el); if (vis(el)) texts.push(el); }
  const cut = [], faint = [], small = [];
  for (const el of texts) {
    const s = getComputedStyle(el), size = parseFloat(s.fontSize), words = one(el.innerText || el.textContent, 30);
    if ((s.overflow !== "visible" || s.textOverflow === "ellipsis") && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) && el.clientWidth > 0 && !/^(auto|scroll)$/.test(s.overflowY) && !/^(auto|scroll)$/.test(s.overflowX) && !/^(TEXTAREA|INPUT|SELECT)$/.test(el.tagName)) cut.push(name(el) + " “" + words + "”");
    if (size && size < 11) small.push(size);
    const fg = rgb(s.color), bg = behind(el);
    if (fg && bg && fg.a > 0.1 && !el.disabled && !el.closest("[disabled],[aria-disabled=true]")) {
      const c = ratio(over(fg, bg), bg), big = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
      if (c < (big ? 3 : 4.5)) faint.push({ c, say: name(el) + " “" + words + "” " + hex(over(fg, bg)) + " on " + hex(bg) + " (" + c.toFixed(1) + ":1, needs " + (big ? "3" : "4.5") + ":1)" });
    }
  }
  const lap = [];
  const rects = texts.slice(0, 250).map((el) => ({ el, r: el.getBoundingClientRect() }));
  for (let i = 0; i < rects.length && lap.length < 4; i++) for (let j = i + 1; j < rects.length && lap.length < 4; j++) {
    const a = rects[i], b = rects[j];
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
    const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (w > 2 && h > 2 && w * h > 0.3 * Math.min(a.r.width * a.r.height, b.r.width * b.r.height)) lap.push(name(a.el) + " “" + one(a.el.innerText, 20) + "” and " + name(b.el) + " “" + one(b.el.innerText, 20) + "”");
  }
  if (cut.length) wrong.push("Text that's cut off (" + cut.length + "): " + cut.slice(0, 4).join("; ") + ".");
  if (lap.length) wrong.push("Text lying on other text: " + lap.join("; ") + ".");
  if (faint.length) { faint.sort((a, b) => a.c - b.c); wrong.push("Text too faint against what's behind it (" + faint.length + "): " + faint.slice(0, 5).map((f) => f.say).join("; ") + "."); }
  if (small.length) wrong.push(small.length + " pieces of text are smaller than 11 px (the smallest " + Math.min.apply(null, small) + " px).");
  if (broken.length && !imgs.length) wrong.push(broken.length + " pictures didn't load.");
  if (!texts.length && !imgs.length) wrong.push("The page is empty: nothing is written or shown on it.");
  lines.push(wrong.length ? "Measurably wrong:\n" + wrong.map((w) => "- " + w).join("\n") : "Measured and fine: nothing is wider than the window, no text is cut off or lies on other text, and all text is strong enough against what's behind it.");
  return lines.join("\n");
})()`;
export const lookAt = (b: Browser): Promise<string> =>
  evaluate(b, LOOK, 8000).then((t) => {
    const s = String(t || "");
    return s.length > 2600 ? `${s.slice(0, 2600)}…` : s;
  });
/** That description, of the page as it is now. */
export function look(chatId: string): Promise<string> {
  return use(chatId, false, async (b) => {
    await settle(b, 2000);
    return lookAt(b);
  });
}
