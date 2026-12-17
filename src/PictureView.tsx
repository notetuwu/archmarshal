// A picture big, over everything — the trip planner's photo viewer: a big picture, a strip of the others along the
// bottom, arrow keys, swipe, scroll to zoom (towards the pointer), drag to move when zoomed, double-click to zoom in
// or back out; Escape or a click beside it closes. Any picture shown small — a step's screenshot, one attached to the
// message box, one in a message sent — clicks to open it here, with the pictures around it to click through.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight, TriangleAlert, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { shotUrl } from "./loop/loop";

/** One picture of a set: what to show, and the words over it (a round, a file's name) and beside it. */
export interface Pic {
  src: string;
  title?: string;
  caption?: string;
}

let showing: { items: Pic[]; at: number } | null = null;
const subs = new Set<() => void>();
const emit = () => {
  for (const f of [...subs]) f();
};
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};

/** Pictures to go through (arrows, keys, the strip along the bottom), starting at `index`. */
export function openPictures(items: Pic[], index = 0) {
  if (!items.length) return;
  showing = { items, at: Math.max(0, Math.min(index, items.length - 1)) };
  emit();
}
/** To picture `i` of the set (wrapping around). */
function showAt(i: number) {
  if (!showing) return;
  const n = showing.items.length;
  showing = { items: showing.items, at: ((i % n) + n) % n };
  emit();
}
/** One picture back or forward (the arrow keys, the buttons at the sides, a swipe). */
function step(by: number) {
  if (showing && showing.items.length > 1) showAt(showing.at + by);
}
export function closePictures() {
  if (!showing) return;
  showing = null;
  emit();
}

/** The pictures a chat's browser took (names served from /api/loop/<chat>/shot/…), in the order they were taken:
 *  a click on one of them opens them all here. */
export function openShotGallery(chatId: string, shots: { name: string; of?: string }[] | undefined, name: string) {
  const all = shots?.length ? shots : [{ name, of: "" }];
  openPictures(
    all.map((s) => ({ src: shotUrl(chatId, s.name), title: s.of || undefined })),
    Math.max(
      0,
      all.findIndex((s) => s.name === name),
    ),
  );
}

/** The viewer itself, mounted once (App.tsx): shows whatever `openPictures` last told it. */
export function PictureViewer() {
  const { t } = useTranslation("common");
  const st = useSyncExternalStore(
    subscribe,
    () => showing,
    () => showing,
  );
  const dlg = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [bad, setBad] = useState(false);
  // Zoom and pan live in a ref: the wheel and the fingers move them straight on the element, and a render must not
  // reset them. `dragged`: the last press moved (a drag, not a click). `touched`: the last press was a finger.
  const zoom = useRef({ s: 1, x: 0, y: 0 });
  const dragged = useRef(false),
    touched = useRef(false);

  const apply = () => {
    const el = img.current;
    if (!el) return;
    const { s, x, y } = zoom.current;
    el.style.transform = s === 1 ? "" : `translate(${x}px, ${y}px) scale(${s})`;
    el.classList.toggle("zoomed", s > 1);
  };
  /** Zooms towards the pointer (the point under it stays put); 1 to 8. */
  const zoomAt = (cx: number, cy: number, next: number) => {
    const el = img.current;
    if (!el) return;
    next = Math.min(8, Math.max(1, next));
    const r = el.getBoundingClientRect();
    const px = cx - (r.left + r.width / 2),
      py = cy - (r.top + r.height / 2);
    const z = zoom.current;
    z.x -= px * (next / z.s - 1);
    z.y -= py * (next / z.s - 1);
    z.s = next;
    if (z.s === 1) {
      z.x = 0;
      z.y = 0;
    }
    apply();
  };

  // The dialog takes the top layer (above any window open over it) and the Escape key; its closing shuts the viewer.
  useEffect(() => {
    const d = dlg.current;
    if (st && d && !d.open) d.showModal();
  }, [st]);
  // A new picture: full size again, its words, and whether it's still there.
  useEffect(() => {
    setBad(false);
    zoom.current = { s: 1, x: 0, y: 0 };
    apply();
  }, [st?.at, st?.items]);
  // The strip follows the picture.
  useEffect(() => {
    strip.current
      ?.querySelector("button.on")
      ?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [st?.at]);

  // The wheel and the fingers: native listeners, because React's wheel is passive (it can't be prevented) and the
  // pointers are captured. They read only refs and the module's state, so they're attached once while open.
  const shown = !!st;
  useEffect(() => {
    const box = dlg.current,
      stg = stage.current;
    if (!shown || !box || !stg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // Over the strip along the bottom, the wheel goes through it sideways.
      const row = (e.target as Element).closest?.(".pv-strip");
      if (row) {
        row.scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        return;
      }
      zoomAt(e.clientX, e.clientY, zoom.current.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2));
    };
    const onDouble = (e: MouseEvent) => {
      if (e.target !== img.current) return;
      e.stopPropagation();
      zoomAt(e.clientX, e.clientY, zoom.current.s > 1 ? 1 : 2.5);
    };
    // A mouse moves a zoomed picture by dragging it.
    const onDown = (e: PointerEvent) => {
      touched.current = e.pointerType === "touch";
      dragged.current = false;
      if (e.pointerType === "touch" || zoom.current.s === 1 || e.target !== img.current) return;
      e.preventDefault();
      const sx = e.clientX - zoom.current.x,
        sy = e.clientY - zoom.current.y;
      const el = img.current;
      el?.setPointerCapture(e.pointerId);
      const move = (m: PointerEvent) => {
        dragged.current = true;
        zoom.current.x = m.clientX - sx;
        zoom.current.y = m.clientY - sy;
        apply();
      };
      el?.addEventListener("pointermove", move);
      el?.addEventListener("pointerup", () => el.removeEventListener("pointermove", move), { once: true });
    };
    // Fingers: two pinch to zoom, one moves a zoomed picture, and a swipe sideways goes to the next or the one before.
    const fingers = new Map<number, PointerEvent>();
    let swipe: { x: number; y: number } | null = null;
    /** The fingers' middle, and how far apart two of them are. */
    const hold = () => {
      const [a, b = a] = [...fingers.values()];
      return {
        x: (a.clientX + b.clientX) / 2,
        y: (a.clientY + b.clientY) / 2,
        gap: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      };
    };
    const onStDown = (e: PointerEvent) => {
      if (e.pointerType !== "touch") return;
      fingers.set(e.pointerId, e);
      stg.setPointerCapture(e.pointerId);
      swipe =
        fingers.size === 1 && zoom.current.s === 1 && (showing?.items.length || 0) > 1
          ? { x: e.clientX, y: e.clientY }
          : null;
    };
    const onStMove = (e: PointerEvent) => {
      if (!fingers.has(e.pointerId)) return;
      const was = hold();
      fingers.set(e.pointerId, e);
      const now = hold();
      if (swipe) {
        const dx = e.clientX - swipe.x;
        if (Math.abs(dx) > 8) {
          dragged.current = true;
          const el = img.current;
          if (el) el.style.transform = `translate(${dx}px, 0)`;
        }
        return;
      }
      if (fingers.size > 1 && was.gap) zoomAt(now.x, now.y, zoom.current.s * (now.gap / was.gap));
      if (zoom.current.s > 1) {
        dragged.current = true;
        zoom.current.x += now.x - was.x;
        zoom.current.y += now.y - was.y;
        apply();
      }
    };
    const lift = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId) || !swipe) return;
      const dx = e.clientX - swipe.x,
        dy = e.clientY - swipe.y;
      swipe = null;
      apply();
      if (e.type === "pointerup" && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
        dragged.current = true;
        step(dx < 0 ? 1 : -1);
      }
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    box.addEventListener("dblclick", onDouble);
    box.addEventListener("pointerdown", onDown, true);
    stg.addEventListener("pointerdown", onStDown);
    stg.addEventListener("pointermove", onStMove);
    stg.addEventListener("pointerup", lift);
    stg.addEventListener("pointercancel", lift);
    return () => {
      box.removeEventListener("wheel", onWheel);
      box.removeEventListener("dblclick", onDouble);
      box.removeEventListener("pointerdown", onDown, true);
      stg.removeEventListener("pointerdown", onStDown);
      stg.removeEventListener("pointermove", onStMove);
      stg.removeEventListener("pointerup", lift);
      stg.removeEventListener("pointercancel", lift);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  if (!st) return null;
  const { items, at } = st,
    cur = items[at],
    many = items.length > 1;
  return (
    <dialog
      ref={dlg}
      className={`pv${many ? " gallery" : ""}`}
      aria-label={t("pictures.aria")}
      onClose={closePictures}
      onClick={(e) => {
        const t = e.target as HTMLElement;
        if (t.closest(".pv-x, .pv-nav, .pv-bar, .pv-strip")) return; // those have their own business
        if (touched.current) {
          // (With the finger captured by the stage, a tap on the picture arrives as one on the stage: told apart by place.)
          const r = img.current?.getBoundingClientRect();
          const on =
            !bad && !!r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
          if (!on && !dragged.current && zoom.current.s === 1) closePictures();
          dragged.current = false;
          return;
        }
        if (t === img.current) {
          if (!dragged.current && zoom.current.s === 1) closePictures();
          dragged.current = false;
          return;
        }
        closePictures();
      }}
      onKeyDown={(e) => {
        if (many && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          e.preventDefault();
          step(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <div className="pv-stage" ref={stage}>
        {bad ? (
          <div className="pv-bad">
            <TriangleAlert /> <span>{t("pictures.missing")}</span>
          </div>
        ) : (
          <img
            ref={img}
            src={cur.src}
            alt={cur.title || cur.caption || t("pictures.alt")}
            draggable={false}
            onError={() => setBad(true)}
          />
        )}
      </div>
      <button type="button" className="pv-x" title={t("actions.closeEscTip")} onClick={closePictures}>
        <X />
      </button>
      {many && (
        <>
          <button type="button" className="pv-nav prev" title={t("pictures.prevTip")} onClick={() => step(-1)}>
            <ChevronLeft />
          </button>
          <button type="button" className="pv-nav next" title={t("pictures.nextTip")} onClick={() => step(1)}>
            <ChevronRight />
          </button>
        </>
      )}
      <div className="pv-bar">
        {many && (
          <span className="pv-count">
            {at + 1} / {items.length}
          </span>
        )}
        {(cur.title || cur.caption) && (
          <span className="pv-caption">
            {cur.title && <b>{cur.title}</b>}
            {cur.title && cur.caption ? " · " : ""}
            {cur.caption}
          </span>
        )}
        <span className="pv-hint">{t("pictures.hint")}</span>
      </div>
      {many && (
        <div className="pv-strip" ref={strip}>
          {items.map((it, i) => (
            <button
              type="button"
              key={i}
              className={i === at ? "on" : ""}
              title={it.title || it.caption || undefined}
              onClick={() => showAt(i)}
            >
              <img
                src={it.src}
                alt=""
                loading="lazy"
                draggable={false}
                onError={(e) => {
                  e.currentTarget.style.visibility = "hidden";
                }}
              />
            </button>
          ))}
        </div>
      )}
    </dialog>
  );
}
