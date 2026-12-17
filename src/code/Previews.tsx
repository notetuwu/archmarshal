// What a file makes, shown in code mode's editor: a picture file as the picture; beside an SVG's text the picture it
// draws, and beside Markdown the text as it reads (both from what's in the editor, saved or not); and the folder's
// pages as a browser shows them, in a pane of their own with back, forward, reload and an address.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../i18n/format";
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  LoaderCircle,
  Minus,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  TriangleAlert,
} from "lucide-react";
import { friendly, getSite, rawUrl } from "./files";
import { linksLeave } from "../links";

const ZOOMS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16];
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** A picture on the checkerboard: made to fit at first; the wheel zooms in and out at the pointer (smoothly, a touchpad's
 *  pinch too), dragging moves it about, a double click goes between fitting and its real size; and it can be put on a
 *  light or a dark ground. */
function Canvas({
  src,
  alt,
  onSize,
  onError,
  ground,
}: {
  src: string;
  alt: string;
  onSize?: (w: number, h: number) => void;
  onError?: () => void;
  /** Offer the light/dark ground switch (for pictures that may be see-through). */ ground?: boolean;
}) {
  const { t } = useTranslation("code");
  const box = useRef<HTMLDivElement>(null);
  /** Where the picture is: null while it's made to fit (in the middle); else its zoom and where its top left corner
   *  is in the box. */
  const [view, setView] = useState<{ z: number; x: number; y: number } | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const [back, setBack] = useState<"" | "light" | "dark">("");
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fit = size && room.w ? Math.min(1, (room.w - 48) / size.w, (room.h - 48) / size.h) || 1 : 1;
  const fitted = useMemo(
    () => ({ z: fit, x: size ? (room.w - size.w * fit) / 2 : 0, y: size ? (room.h - size.h * fit) / 2 : 0 }),
    [fit, size, room],
  );
  const now = view ?? fitted;
  /** The latest of these, for the listeners below (they're set up once). */
  const live = useRef({ now, size, room });
  live.current = { now, size, room };
  /** Kept in sight: it can be moved anywhere, as long as a strip of it stays inside the box. */
  const held = (v: { z: number; x: number; y: number }) => {
    const { size: s, room: r } = live.current;
    if (!s) return v;
    const w = s.w * v.z,
      h = s.h * v.z;
    const keep = (len: number, space: number) => Math.min(80, len, space);
    const lim = (at: number, len: number, space: number) => clamp(at, keep(len, space) - len, space - keep(len, space));
    return { z: v.z, x: lim(v.x, w, r.w), y: lim(v.y, h, r.h) };
  };
  /** To a zoom, keeping the point of the picture under (px, py) of the box where it is (the box's middle by default). */
  const zoomTo = useCallback((z: number, px?: number, py?: number) => {
    const { now: at, room: r } = live.current,
      to = clamp(z, ZOOMS[0], ZOOMS[ZOOMS.length - 1]);
    const cx = px ?? r.w / 2,
      cy = py ?? r.h / 2;
    setView(held({ z: to, x: cx - ((cx - at.x) / at.z) * to, y: cy - ((cy - at.y) / at.z) * to }));
  }, []);
  const step = useCallback(
    (dir: number) => {
      const z = live.current.now.z;
      zoomTo(
        dir > 0
          ? (ZOOMS.find((v) => v > z * 1.01) ?? ZOOMS[ZOOMS.length - 1])
          : ([...ZOOMS].reverse().find((v) => v < z * 0.99) ?? ZOOMS[0]),
      );
    },
    [zoomTo],
  );
  // The wheel zooms at the pointer (not the page: the listener has to be able to stop it). A mouse's notch is a fixed
  // step; a touchpad sends many small ones, and its pinch comes as the wheel with Ctrl.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.deltaY) return;
      e.preventDefault();
      const r = el.getBoundingClientRect(),
        lines = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      zoomTo(
        live.current.now.z * Math.exp(-clamp(lines, -240, 240) * (e.ctrlKey ? 0.01 : 0.0022)),
        e.clientX - r.left,
        e.clientY - r.top,
      );
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoomTo]);
  // Dragging moves it (with the mouse, a pen or a finger).
  const drag = useRef<{ id: number; x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null);
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    (e.currentTarget.parentElement as HTMLElement | null)?.focus({ preventScroll: true });
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      ox: live.current.now.x,
      oy: live.current.now.y,
      moved: false,
    };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    if (!d.moved) {
      d.moved = true;
      setDragging(true);
    }
    setView(held({ z: live.current.now.z, x: d.ox + dx, y: d.oy + dy }));
  };
  const up = (e: React.PointerEvent) => {
    if (drag.current?.id === e.pointerId) {
      drag.current = null;
      setDragging(false);
    }
  };
  /** A double click: to its real size at that point, or back to fitting. */
  const twice = (e: React.MouseEvent) => {
    if (view && Math.abs(view.z - 1) < 0.001) return setView(null);
    const r = e.currentTarget.getBoundingClientRect();
    zoomTo(1, e.clientX - r.left, e.clientY - r.top);
  };
  const keys = (e: React.KeyboardEvent) => {
    const by = e.shiftKey ? 200 : 60,
      arrows: Record<string, [number, number]> = {
        ArrowLeft: [by, 0],
        ArrowRight: [-by, 0],
        ArrowUp: [0, by],
        ArrowDown: [0, -by],
      };
    if (arrows[e.key] && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const n = live.current.now;
      return setView(held({ z: n.z, x: n.x + arrows[e.key][0], y: n.y + arrows[e.key][1] }));
    }
    if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      step(1);
    } else if (e.key === "-") {
      e.preventDefault();
      step(-1);
    } else if (e.key === "0") {
      e.preventDefault();
      setView(null);
    } else if (e.key === "1") {
      e.preventDefault();
      zoomTo(1);
    }
  };
  const w = size ? Math.max(1, size.w * now.z) : 0,
    h = size ? Math.max(1, size.h * now.z) : 0;
  const canMove = !!size && (w > room.w || h > room.h || !!view);
  return (
    <div className={`cs-canvas${back ? ` ${back}` : ""}`} tabIndex={0} onKeyDown={keys}>
      <div
        className={`cs-canvas-in${dragging ? " dragging" : canMove ? " movable" : ""}`}
        ref={box}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onDoubleClick={twice}
        title={t("previews.canvasTip")}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          style={
            size
              ? {
                  width: w,
                  height: h,
                  transform: `translate(${Math.round(now.x)}px, ${Math.round(now.y)}px)`,
                  imageRendering: now.z >= 3 ? "pixelated" : undefined,
                }
              : { visibility: "hidden" }
          }
          onLoad={(e) => {
            const iw = e.currentTarget.naturalWidth || 300,
              ih = e.currentTarget.naturalHeight || 150;
            setSize({ w: iw, h: ih });
            onSize?.(iw, ih);
          }}
          onError={onError}
        />
      </div>
      <div className="cs-canvas-tools">
        {ground && (
          <>
            <button
              type="button"
              className={`icon-btn${back === "light" ? " on" : ""}`}
              aria-pressed={back === "light"}
              title={t("previews.lightTip")}
              onClick={() => setBack(back === "light" ? "" : "light")}
            >
              <Sun />
            </button>
            <button
              type="button"
              className={`icon-btn${back === "dark" ? " on" : ""}`}
              aria-pressed={back === "dark"}
              title={t("previews.darkTip")}
              onClick={() => setBack(back === "dark" ? "" : "dark")}
            >
              <Moon />
            </button>
            <i />
          </>
        )}
        <div className="seg">
          <button
            type="button"
            className={view == null ? "on" : ""}
            title={t("previews.fitTip")}
            onClick={() => setView(null)}
          >
            {t("previews.fit")}
          </button>
          <button
            type="button"
            className={view && Math.abs(view.z - 1) < 0.001 ? "on" : ""}
            title={t("previews.actualTip")}
            onClick={() => zoomTo(1)}
          >
            1:1
          </button>
        </div>
        <button
          type="button"
          className="icon-btn"
          title={t("previews.zoomOutTip")}
          disabled={now.z <= ZOOMS[0]}
          onClick={() => step(-1)}
        >
          <Minus />
        </button>
        <span className="cs-zoom" title={t("previews.zoomTip")}>
          {formatNumber(Math.round(now.z * 100) / 100, { style: "percent" })}
        </span>
        <button
          type="button"
          className="icon-btn"
          title={t("previews.zoomInTip")}
          disabled={now.z >= ZOOMS[ZOOMS.length - 1]}
          onClick={() => step(1)}
        >
          <Plus />
        </button>
      </div>
    </div>
  );
}

/** A picture file (png, jpg, gif, webp…), shown as the picture. `v`: a number that changes when the file does. */
export function ImageView({
  root,
  path,
  v,
  onSize,
}: {
  root: string;
  path: string;
  v: number;
  onSize: (w: number, h: number) => void;
}) {
  const { t } = useTranslation("code");
  const [bad, setBad] = useState(0);
  if (bad === v)
    return (
      <div className="cs-none warn">
        <TriangleAlert />
        <span>{t("previews.imageError")}</span>
        <button type="button" className="btn small" onClick={() => setBad(-1)}>
          <RefreshCw /> {t("common:actions.tryAgain")}
        </button>
      </div>
    );
  return <Canvas key={bad} src={rawUrl(root, path, v)} alt={path} onSize={onSize} onError={() => setBad(v)} />;
}

/** The picture an SVG's text draws, beside the text. It's given to an <img> as an address made of the text, never put
 *  into the page, so nothing in it runs. While the text is being typed and isn't a picture, the last one that was stays. */
export function SvgSide({ text, name }: { text: string; name: string }) {
  const { t } = useTranslation("code");
  const src = useMemo(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`, [text]);
  const [good, setGood] = useState(src);
  const [bad, setBad] = useState(false);
  // (Tried out of sight first: a text that isn't a picture yet doesn't blank the one that's shown.)
  useEffect(() => {
    let on = true;
    const img = new Image();
    img.onload = () => {
      if (on) {
        setGood(src);
        setBad(false);
      }
    };
    img.onerror = () => {
      if (on) setBad(true);
    };
    img.src = src;
    return () => {
      on = false;
    };
  }, [src]);
  return (
    <div className="cs-sideview">
      <Canvas src={good} alt={name} ground />
      {bad && (
        <div className="cs-sideview-note">
          <TriangleAlert /> {t("previews.svgInvalid")}
        </div>
      )}
    </div>
  );
}

/** Markdown as it reads, beside its text: the chat's look. */
export function MarkdownSide({ text }: { text: string }) {
  // (The lines on top of a file between two "---" are its label, not its text.)
  const body = useMemo(() => {
    const end = text.startsWith("---") ? text.indexOf("\n---", 3) : -1;
    return end < 0 ? text : text.slice(text.indexOf("\n", end + 1) + 1);
  }, [text]);
  return (
    <div className="cs-sideview">
      <div className="cs-read md">
        <Markdown
          remarkPlugins={[remarkGfm]}
          components={{ a: ({ node: _node, ...p }) => <a {...p} target="_blank" rel="noreferrer" /> }}
        >
          {body}
        </Markdown>
      </div>
    </div>
  );
}

/** What a page inside the preview tells this one: a link to another of the folder's pages was clicked (`go`, the
 *  page's path in the folder), or how far down it's scrolled now. */
interface SiteNote {
  type: "code-site";
  go?: string;
  scroll?: number;
}
/** A few lines put on top of a previewed page (as the chat's own previews do): links to the folder's other pages are
 *  told to the frame's owner instead of followed, so the address, Back and Forward know where the preview is; links to
 *  the web open in a tab of their own (from the installed app's window, in the default browser: links.ts); and the page says how far it's scrolled, and goes back there after a reload. */
const helper = (site: string, page: string) =>
  `<base href="${page.replace(/"/g, "%22")}"><script>(function(){var B=${JSON.stringify(site)};
${
  linksLeave()
    ? `function away(h){try{var x=new URL(h,document.baseURI);return /^https?:$/.test(x.protocol)&&x.href.indexOf(B)!==0&&(parent.postMessage({type:"portal-link",url:x.href},"*"),true)}catch(x){return false}}
var o=window.open;window.open=function(u){return u&&away(String(u))?null:o.apply(window,arguments)};
["click","auxclick"].forEach(function(n){addEventListener(n,function(e){if(e.defaultPrevented||e.button>1)return;var a=e.target&&e.target.closest&&e.target.closest("a[href],area[href]");if(a&&!a.hasAttribute("download")&&away(a.getAttribute("href")))e.preventDefault()},true)});
`
    : ""
}addEventListener("click",function(e){if(e.defaultPrevented||e.button||e.ctrlKey||e.metaKey||e.shiftKey)return;var a=e.target&&e.target.closest&&e.target.closest("a[href]");if(!a||a.hasAttribute("download"))return;
var u;try{u=new URL(a.getAttribute("href"),document.baseURI)}catch(x){return}
if(u.href.indexOf(B)!==0){if(/^https?:/.test(u.protocol)){e.preventDefault();window.open(u.href,"_blank","noopener")}return}
var h=new URL(document.baseURI);if(u.pathname===h.pathname&&u.search===h.search){e.preventDefault();var t=u.hash?document.getElementById(decodeURIComponent(u.hash.slice(1))):null;if(t)t.scrollIntoView();else scrollTo(0,0);return}
if(a.target==="_blank")return;e.preventDefault();parent.postMessage({type:"code-site",go:u.href.slice(B.length)},"*")},true);
var s;addEventListener("scroll",function(){clearTimeout(s);s=setTimeout(function(){parent.postMessage({type:"code-site",scroll:scrollY},"*")},120)},true);
addEventListener("message",function(e){if(e.data&&e.data.type==="code-site-scroll")scrollTo(0,e.data.y)});})();</` +
  `script>`;
/** A page's text with the helper in it: at the start of its head (or where a head would be). */
function withHelper(html: string, site: string, page: string): string {
  const add = helper(site, page),
    at = /<head[^>]*>/i.exec(html) || /<html[^>]*>/i.exec(html) || /<!doctype[^>]*>/i.exec(html);
  return at ? html.slice(0, at.index + at[0].length) + add + html.slice(at.index + at[0].length) : add + html;
}

/** The folder's pages as a browser shows them: a frame holding the page the server serves for the folder, shut off
 *  from this page (a sandbox without same-origin: scripts run, but reach nothing of Archmarshal), with back, forward,
 *  reload and an address field. What the page links by relative paths comes from the folder. `n`: a number that changes
 *  when files of the folder changed; the page is then loaded again, and scrolled to where it was. */
export function WebView({
  root,
  path,
  n,
  onPath,
}: {
  root: string;
  /** The page, relative to the folder. */ path: string;
  n: number;
  onPath: (path: string) => void;
}) {
  const { t } = useTranslation("code");
  const frame = useRef<HTMLIFrameElement>(null);
  /** The page that is shown: the frame's content (`doc`: its text with the helper; else `src`, for what isn't a page). */
  const [page, setPage] = useState<{ n: number; doc?: string; src: string } | null>(null);
  const [error, setError] = useState("");
  /** The pages gone to, and which of them is shown. */
  const [trail, setTrail] = useState<{ list: string[]; at: number }>({ list: [path], at: 0 });
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const scroll = useRef(0),
    asked = useRef(path),
    seq = useRef(0),
    first = useRef(true);
  const shown = trail.list[trail.at] || path;
  /** Loads the page (again). The folder's address is asked for first, as it's gone after the server started anew. */
  const load = useCallback(
    async (at: string) => {
      const mine = ++seq.current;
      setBusy(true);
      setError("");
      try {
        const base = await getSite(root),
          [file, rest = ""] = at.split(/(?=[?#])/, 2),
          tail = at.slice(file.length);
        const src = `${base}${file.split("/").map(encodeURIComponent).join("/")}${tail || rest}`;
        const res = await fetch(src.split("#")[0]);
        if (mine !== seq.current) return;
        if (!res.ok)
          throw new Error(
            res.status === 404
              ? t("previews.web.notFound", { file })
              : (await res.json().catch(() => null))?.error || `${res.status} ${res.statusText}`,
          );
        const html = /html/i.test(res.headers.get("content-type") || "") ? await res.text() : null;
        if (mine !== seq.current) return;
        const site = new URL(base, location.href).href,
          full = new URL(src, location.href).href;
        setPage({ n: mine, src, doc: html == null ? undefined : withHelper(html, site, full) });
      } catch (e) {
        if (mine === seq.current) {
          setBusy(false);
          setError(friendly(e) || t("previews.web.error"));
        }
      }
    },
    [root, t],
  );
  const go = useCallback(
    (to: string) => {
      const next =
        to
          .trim()
          .replace(/\\/g, "/")
          .replace(/^\.?\/+/, "") || "index.html";
      setTrail((t) => (t.list[t.at] === next ? t : { list: [...t.list.slice(0, t.at + 1), next], at: t.at + 1 }));
      scroll.current = 0;
      load(next);
    },
    [load],
  );
  useEffect(() => {
    load(asked.current);
  }, [load]);
  // Asked for another page from outside (the Preview button on another file).
  useEffect(() => {
    if (path !== asked.current) {
      asked.current = path;
      go(path);
    }
  }, [path, go]);
  useEffect(() => {
    asked.current = shown;
    onPath(shown);
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  // Files changed: the page is loaded again (it stays where it's scrolled to).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    load(asked.current);
  }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  // What the page says: a link to another of the folder's pages was clicked, or how far it's scrolled.
  useEffect(() => {
    const heard = (e: MessageEvent) => {
      const d = e.data as SiteNote | null;
      if (e.source !== frame.current?.contentWindow || !d || d.type !== "code-site") return;
      if (typeof d.scroll === "number") scroll.current = d.scroll;
      if (typeof d.go === "string") {
        let to = d.go;
        try {
          to = decodeURI(d.go);
        } catch {
          /* as it is */
        }
        go(to);
      }
    };
    window.addEventListener("message", heard);
    return () => window.removeEventListener("message", heard);
  }, [go]);
  const step = (by: number) => {
    const at = clamp(trail.at + by, 0, trail.list.length - 1);
    setTrail((t) => ({ ...t, at }));
    scroll.current = 0;
    load(trail.list[at]);
  };
  const loaded = () => {
    setBusy(false);
    if (scroll.current) frame.current?.contentWindow?.postMessage({ type: "code-site-scroll", y: scroll.current }, "*");
  };
  return (
    <div className="cs-web">
      <div className="cs-web-bar">
        <button
          type="button"
          className="icon-btn"
          title={t("common:actions.back")}
          disabled={trail.at < 1}
          onClick={() => step(-1)}
        >
          <ArrowLeft />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t("common:actions.forward")}
          disabled={trail.at >= trail.list.length - 1}
          onClick={() => step(1)}
        >
          <ArrowRight />
        </button>
        <button type="button" className="icon-btn" title={t("previews.web.reload")} onClick={() => load(shown)}>
          {busy ? <LoaderCircle className="spin" /> : <RefreshCw />}
        </button>
        <input
          className="cs-web-at"
          spellCheck={false}
          aria-label={t("previews.web.pathAria")}
          value={typed ?? shown}
          onChange={(e) => setTyped(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={() => setTyped(null)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              go(e.currentTarget.value);
              setTyped(null);
              e.currentTarget.blur();
            }
            if (e.key === "Escape") {
              setTyped(null);
              e.currentTarget.blur();
            }
          }}
        />
        <a
          className="icon-btn"
          title={t("previews.web.openTip")}
          href={page?.src || undefined}
          target="_blank"
          rel="noreferrer"
          aria-disabled={!page}
        >
          <ExternalLink />
        </a>
      </div>
      {error ? (
        <div className="cs-none warn">
          <TriangleAlert />
          <span>{error}</span>
          <button type="button" className="btn small" onClick={() => load(shown)}>
            <RefreshCw /> {t("common:actions.tryAgain")}
          </button>
        </div>
      ) : !page ? (
        <div className="cs-none">
          <LoaderCircle className="spin" /> {t("previews.web.starting")}
        </div>
      ) : (
        <iframe
          key={page.n}
          ref={frame}
          className="cs-web-frame"
          title={t("previews.web.frame", { path: shown })}
          sandbox="allow-scripts allow-forms allow-popups"
          onLoad={loaded}
          {...(page.doc != null ? { srcDoc: page.doc } : { src: page.src })}
        />
      )}
    </div>
  );
}
