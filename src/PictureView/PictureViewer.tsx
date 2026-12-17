// The viewer itself: the dialog with the big picture, the buttons at the sides, the words under it and the strip of
// the others along the bottom.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight, TriangleAlert, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { closePictures, getShowing, showAt, step, subscribe } from "./store";
import { usePanZoom } from "./usePanZoom";

/** The viewer itself, mounted once (App.tsx): shows whatever `openPictures` last told it. */
export function PictureViewer() {
  const { t } = useTranslation("common");
  const st = useSyncExternalStore(subscribe, getShowing, getShowing);
  const dlg = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [bad, setBad] = useState(false);
  const shown = !!st;
  const { zoom, dragged, touched, apply } = usePanZoom(dlg, stage, img, shown);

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
