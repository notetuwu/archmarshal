// Doing something on the page as a person would: clicking, typing, scrolling.
import { BrowserSays, short } from "./state";
import { send, settle } from "./protocol";
import { use } from "./session";
import { stayed } from "./pages";
import { evaluate, titleOf, troubles } from "./open";

/** Finds what to click or type into, in the page. (Plain script in a string: what the server's own build adds to a
 *  function wouldn't be there in the page.) */
const FIND = String.raw`(function (want, sel, field) {
  const vis = (el) => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const s = getComputedStyle(el); return s.visibility !== "hidden" && s.display !== "none" && s.opacity !== "0"; };
  const label = (el) => String(el.tagName === "SELECT" ? el.getAttribute("aria-label") || el.name || "" : el.innerText || el.value || el.getAttribute("aria-label") || el.placeholder || el.title || el.alt || "").replace(/\s+/g, " ").trim();
  const say = (el) => { const t = label(el); return "<" + el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + ">" + (t ? " “" + t.slice(0, 60) + "”" : ""); };
  const fieldWords = (el) => [el.placeholder, el.getAttribute("aria-label"), el.name, el.id, el.labels && [...el.labels].map((l) => l.innerText).join(" "), el.title].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  let el = null, others = [];
  if (sel) {
    try { el = document.querySelector(sel); } catch (e) { el = null; if (!field) return { error: "That isn't a selector the page understands: " + sel }; }
    if (!el && field) {
      // (For typing: the field's label or placeholder will do as well.)
      const q = sel.replace(/\s+/g, " ").trim().toLowerCase();
      const fields = [...document.querySelectorAll("input,textarea,select,[contenteditable=''],[contenteditable='true']")].filter(vis);
      el = fields.find((f) => fieldWords(f).toLowerCase() === q) || fields.find((f) => fieldWords(f).toLowerCase().includes(q)) || null;
      if (!el) return { error: "none", candidates: fields.map((f) => (fieldWords(f) || f.tagName.toLowerCase()).slice(0, 50)).slice(0, 20) };
    }
    if (!el) return { error: "Nothing on the page matches the selector " + sel + "." };
    if (!vis(el)) return { error: say(el) + " is on the page but can't be seen (hidden, or without a size)." };
  } else if (field) { el = document.activeElement; if (!el || el === document.body) return { error: "Nothing has the cursor: say which field (selector)." }; }
  else {
    const q = String(want).replace(/\s+/g, " ").trim().toLowerCase();
    const scored = [];
    for (const e of document.querySelectorAll("a,button,input,select,textarea,summary,label,[role],[onclick],[tabindex],li,td,th,span,div,h1,h2,h3,h4,p,img,svg")) {
      const t = label(e).toLowerCase();
      if (!t || t.length > 400 || !vis(e)) continue;
      let s = t === q ? 100 : t.startsWith(q) ? 60 : t.includes(q) ? 40 : 0;
      if (!s) continue;
      const role = e.getAttribute("role") || "";
      if (/^(A|BUTTON|INPUT|SELECT|SUMMARY|LABEL|TEXTAREA)$/.test(e.tagName) || /^(button|link|tab|menuitem|option|checkbox|radio|switch)$/.test(role) || e.onclick || getComputedStyle(e).cursor === "pointer") s += 30;
      s -= Math.min(25, Math.max(0, t.length - q.length) / 3);
      scored.push({ e, s });
    }
    scored.sort((a, b) => b.s - a.s || (a.e.contains(b.e) ? 1 : b.e.contains(a.e) ? -1 : 0));
    el = scored[0] ? scored[0].e : null;
    if (!el) {
      const offers = [...document.querySelectorAll("a,button,input[type=submit],input[type=button],[role=button],[role=tab],[role=link],summary")].filter(vis).map(label).filter(Boolean);
      return { error: "none", candidates: [...new Set(offers)].slice(0, 25) };
    }
    others = scored.slice(1, 6).filter((x) => x.s >= scored[0].s - 5 && !x.e.contains(el) && !el.contains(x.e)).slice(0, 3).map((x) => say(x.e));
  }
  el.scrollIntoView({ block: "center", inline: "center" });
  const r = el.getBoundingClientRect(), x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), y = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1);
  const top = document.elementFromPoint(x, y);
  const covered = top && top !== el && !el.contains(top) && !top.contains(el) ? say(top) : "";
  let kind = el.tagName === "SELECT" ? "select" : el.tagName === "INPUT" && /^(checkbox|radio|file|range|color|button|submit|reset|image)$/.test(el.type) ? el.type : el.isContentEditable ? "editable" : /^(INPUT|TEXTAREA)$/.test(el.tagName) ? "text" : "other";
  if (field) {
    window.__amField = el;
    if (kind === "text" || kind === "editable") { el.focus(); if (el.select) el.select(); else { const range = document.createRange(); range.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(range); } }
  }
  return { x, y, what: say(el), others, covered, disabled: !!el.disabled, kind, had: field && "value" in el ? String(el.value || "") : "" };
})`;

/** Clicks what shows this text (the best match among what can be seen), or what a selector names. */
export function click(chatId: string, o: { text?: string; selector?: string }): Promise<string> {
  const text = String(o.text || "").trim(),
    selector = String(o.selector || "").trim();
  if (!text && !selector)
    throw new BrowserSays('Say what to click: {"text": "Add"} (what\'s written on it) or {"selector": "#save"}.');
  return use(chatId, false, async (b) => {
    const hit = await evaluate(b, `${FIND}(${JSON.stringify(text)}, ${JSON.stringify(selector)}, false)`);
    if (hit?.error === "none")
      return `Nothing that can be seen on the page says “${short(text, 60)}”. ${hit.candidates?.length ? `What can be clicked there: ${hit.candidates.map((c: string) => `“${short(c, 40)}”`).join(", ")}.` : "Nothing on it looks clickable (browser_text shows what's written there)."}`;
    if (hit?.error) return hit.error;
    if (hit.disabled) return `${hit.what} is switched off (disabled): not clicked.`;
    const before = { errors: b.errors.length, failed: b.failed.length },
      was = b.url;
    const mouse = { x: hit.x, y: hit.y, button: "left", clickCount: 1 };
    await send(b, "Input.dispatchMouseEvent", { type: "mouseMoved", x: hit.x, y: hit.y });
    await send(b, "Input.dispatchMouseEvent", { type: "mousePressed", ...mouse });
    await send(b, "Input.dispatchMouseEvent", { type: "mouseReleased", ...mouse });
    await settle(b);
    const away = await stayed(b);
    if (away) return `Clicked ${hit.what}. ${away}`;
    return [
      `Clicked ${hit.what}.${hit.covered ? ` Mind: ${hit.covered} lies on top of it at that spot, so the click went to that.` : ""}${hit.others?.length ? ` (Others that matched as well: ${hit.others.join(", ")}; name it by a selector if this was the wrong one.)` : ""}`,
      b.url !== was ? `The page is now ${b.url}${await titleOf(b).then((t) => (t ? `: “${t}”` : ""))}.` : "",
      troubles(b, b.url !== was ? undefined : before),
    ]
      .filter(Boolean)
      .join("\n");
  });
}

/** Types into a field (a selector, or the field's label or placeholder), in place of what was in it. */
export function type(chatId: string, o: { selector?: string; text?: string; enter?: boolean }): Promise<string> {
  const selector = String(o.selector || "").trim(),
    text = String(o.text ?? "");
  return use(chatId, false, async (b) => {
    const hit = await evaluate(b, `${FIND}("", ${JSON.stringify(selector)}, true)`);
    if (hit?.error === "none")
      return `No field on the page matches “${short(selector, 60)}”. ${hit.candidates?.length ? `The fields there: ${hit.candidates.map((c: string) => `“${c}”`).join(", ")}.` : "There are no fields on it."}`;
    if (hit?.error) return hit.error;
    if (hit.disabled) return `${hit.what} is switched off (disabled): nothing typed.`;
    const before = { errors: b.errors.length, failed: b.failed.length },
      was = b.url;
    if (hit.kind === "select") {
      const picked = await evaluate(
        b,
        `(function (q) { const el = window.__amField, o = [...el.options].find((o) => o.text.trim().toLowerCase() === q || o.value.toLowerCase() === q) || [...el.options].find((o) => o.text.toLowerCase().includes(q)); if (!o) return { options: [...el.options].map((o) => o.text.trim()).slice(0, 30) }; el.value = o.value; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); return { picked: o.text.trim() }; })(${JSON.stringify(text.trim().toLowerCase())})`,
      );
      if (!picked?.picked)
        return `${hit.what} has no choice “${short(text, 60)}”. Its choices: ${(picked?.options || []).map((c: string) => `“${c}”`).join(", ")}.`;
      await settle(b);
      return [`Picked “${picked.picked}” in ${hit.what}.`, troubles(b, before)].filter(Boolean).join("\n");
    }
    if (hit.kind !== "text" && hit.kind !== "editable")
      return `${hit.what} isn't a field to type into${/checkbox|radio|button|submit/.test(hit.kind) ? ": click it instead (browser_click)" : ""}.`;
    if (text) await send(b, "Input.insertText", { text });
    else if (hit.had)
      for (const type of ["keyDown", "keyUp"])
        await send(b, "Input.dispatchKeyEvent", { type, key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 });
    if (o.enter) {
      const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
      await send(b, "Input.dispatchKeyEvent", { type: "keyDown", ...key, text: "\r", unmodifiedText: "\r" });
      await send(b, "Input.dispatchKeyEvent", { type: "keyUp", ...key });
    }
    await settle(b);
    const away = await stayed(b);
    if (away) return `Typed into ${hit.what}. ${away}`;
    return [
      `Typed “${short(text, 80)}” into ${hit.what.replace(/ “.*”$/, "")}${o.enter ? " and pressed Enter" : ""}.`,
      b.url !== was ? `The page is now ${b.url}.` : "",
      troubles(b, b.url !== was ? undefined : before),
    ]
      .filter(Boolean)
      .join("\n");
  });
}

/** Scrolls: to the top, the bottom, a number of pixels from the top, or until what a selector names shows. */
export function scroll(chatId: string, to: unknown): Promise<string> {
  const said = typeof to === "number" ? to : String(to ?? "").trim();
  return use(chatId, false, async (b) => {
    const r = await evaluate(
      b,
      `(function (to) {
      const h = Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);
      if (to === "top") scrollTo(0, 0); else if (to === "bottom") scrollTo(0, h);
      else if (typeof to === "number" || /^-?\\d+(px)?$/.test(to)) scrollTo(0, parseInt(to, 10));
      else { let el = null; try { el = document.querySelector(to); } catch (e) { return { error: "That isn't a selector the page understands: " + to }; } if (!el) return { error: "Nothing on the page matches " + to + "." }; el.scrollIntoView({ block: "start" }); }
      return { y: Math.round(scrollY), h: h, view: innerHeight };
    })(${JSON.stringify(said)})`,
    );
    if (r?.error) return `${r.error} Scroll to "top", "bottom", a number of pixels, or a selector.`;
    await settle(b, 2000);
    return r.h <= r.view + 2
      ? "The whole page already shows in the window: there is nothing to scroll."
      : `Scrolled: the window now shows ${r.y}–${r.y + r.view} of the page's ${r.h} px.`;
  });
}
