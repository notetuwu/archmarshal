// The tooltip of every button and field in Archmarshal: its own small box in the theme's look instead of the
// browser's. Nothing changes where a tooltip is written: an element's `title` is still what it says. One listener
// on the page takes the title of whatever the pointer (or the keyboard) comes to, holds it while the pointer is there
// (so the browser's own doesn't also show; it's put back when the pointer leaves), and shows it in one shared box: after a short wait, at once when another was
// showing a moment ago, under the element or above it where there's no room, and gone on a click, a key or a
// scroll. A title's line breaks are kept. Apps' pages (frames) keep their own tooltips.
const SHOW_MS = 450,
  WARM_MS = 350,
  GAP = 7,
  EDGE = 6;
/** Where an element's title is held while the pointer is on it. */
const TIP = "data-tip";
/** The element whose title is held now. */
let held: Element | null = null;
/** Those around it that have a title of their own (a row around a button): theirs are held too while the pointer is
 *  inside, or the browser would show the row's while this shows the button's. */
let around: Element[] = [];
const giveBack = (el: Element) => {
  const t = el.getAttribute(TIP);
  el.removeAttribute(TIP);
  if (t && !el.hasAttribute("title") && el.isConnected) el.setAttribute("title", t);
};
/** Gives an element its title back (unless the page gave it a new one meanwhile). */
function release() {
  const el = held;
  held = null;
  for (const a of around) giveBack(a);
  around = [];
  if (el) giveBack(el);
}
let box: HTMLDivElement | null = null;
let at: Element | null = null;
let timer = 0,
  hiddenAt = 0;

function textOf(el: Element): string {
  // (A title set again since, by the page, is the newer one.)
  const t = el.getAttribute("title");
  if (t != null) {
    el.removeAttribute("title");
    if (t) el.setAttribute(TIP, t);
    else el.removeAttribute(TIP);
  }
  return el.getAttribute(TIP) || "";
}
/** The nearest element with something to say, from where the pointer is. */
function holder(from: EventTarget | null): Element | null {
  for (let el = from instanceof Element ? from : null; el && el !== document.body; el = el.parentElement) {
    if (el.namespaceURI !== "http://www.w3.org/1999/xhtml" && !(el instanceof SVGSVGElement)) continue;
    if (el.hasAttribute("title") || el === held) {
      if (el !== held) {
        release();
        held = el;
      }
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement)
        if (a.hasAttribute("title") && !around.includes(a)) {
          const t = a.getAttribute("title")!;
          a.removeAttribute("title");
          if (t) a.setAttribute(TIP, t);
          around.push(a);
        }
      return textOf(el) ? el : null;
    }
  }
  return null;
}
function hide() {
  clearTimeout(timer);
  if (box?.matches(":popover-open")) {
    box.hidePopover();
    hiddenAt = Date.now();
  }
  at = null;
}
/** The pointer stays on the element but its tooltip goes (a click, a key): it comes back when the pointer returns. */
let quiet: Element | null = null;
function dismiss() {
  quiet = held;
  hide();
}
function show(el: Element) {
  const text = textOf(el);
  if (!text || !el.isConnected) return hide();
  if (!box) {
    box = document.createElement("div");
    box.className = "tip";
    box.setAttribute("role", "tooltip");
    box.popover = "manual";
    document.body.append(box);
  }
  box.textContent = text;
  // (Shown again each time, so it's above a dialog opened since.)
  if (box.matches(":popover-open")) box.hidePopover();
  box.style.left = "0px";
  box.style.top = "0px";
  box.showPopover();
  const r = el.getBoundingClientRect(),
    w = box.offsetWidth,
    h = box.offsetHeight,
    vw = innerWidth,
    vh = innerHeight;
  const below = r.bottom + GAP + h <= vh - EDGE || r.top - GAP - h < EDGE;
  box.style.left = `${Math.round(Math.max(EDGE, Math.min(vw - w - EDGE, r.left + r.width / 2 - w / 2)))}px`;
  box.style.top = `${Math.round(below ? Math.min(vh - h - EDGE, r.bottom + GAP) : r.top - GAP - h)}px`;
}
function come(el: Element | null, now = false) {
  if (!el) release();
  if (el === at) return;
  const was = box?.matches(":popover-open");
  hide();
  if (!el) return;
  at = el;
  timer = window.setTimeout(
    () => {
      if (at === el) show(el);
    },
    now || was || Date.now() - hiddenAt < WARM_MS ? 60 : SHOW_MS,
  );
}

export function startTooltips() {
  if (typeof HTMLElement === "undefined" || !("popover" in HTMLElement.prototype)) return; // (an old browser keeps its own)
  document.addEventListener(
    "pointerover",
    (e) => {
      if (e.pointerType === "touch") return;
      const el = holder(e.target);
      if (el !== quiet) {
        quiet = null;
        come(el);
      }
    },
    true,
  );
  document.addEventListener(
    "pointerout",
    (e) => {
      if (held && !(e.relatedTarget instanceof Node && held.contains(e.relatedTarget))) {
        quiet = null;
        come(holder(e.relatedTarget));
      }
    },
    true,
  );
  document.addEventListener("pointerdown", dismiss, true);
  document.addEventListener("keydown", dismiss, true);
  document.addEventListener("wheel", dismiss, { capture: true, passive: true });
  document.addEventListener("scroll", dismiss, true);
  addEventListener("blur", () => {
    hide();
    release();
  });
  // The keyboard coming to a button shows what it does, too.
  document.addEventListener(
    "focusin",
    (e) => {
      const el =
        e.target instanceof Element &&
        e.target.matches(":focus-visible") &&
        !e.target.matches("input, textarea, select, [contenteditable]")
          ? holder(e.target)
          : null;
      if (el) come(el, true);
    },
    true,
  );
  document.addEventListener(
    "focusout",
    () => {
      if (held && !held.matches(":hover")) {
        hide();
        release();
      }
    },
    true,
  );
}
