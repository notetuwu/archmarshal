// What a file makes, shown in code mode's editor: a picture file as the picture; beside an SVG's text the picture it
// draws, and beside Markdown the text as it reads (both from what's in the editor, saved or not); and the folder's
// pages as a browser shows them, in a pane of their own with back, forward, reload and an address.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowLeft, ArrowRight, ExternalLink, LoaderCircle, Minus, Moon, Plus, RefreshCw, Sun, TriangleAlert } from "lucide-react";
import { getSite, rawUrl } from "./files";

const ZOOMS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16];
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** A picture on the checkerboard: made to fit, or at a zoom (the wheel, the buttons, Ctrl + and −); and on a light or a
 *  dark ground. `fit` at first; a click on the picture goes between fitting and its real size. */
function Canvas({ src, alt, onSize, onError, ground }: { src: string; alt: string; onSize?: (w: number, h: number) => void; onError?: () => void; /** Offer the light/dark ground switch (for pictures that may be see-through). */ ground?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  /** null: made to fit. */
  const [zoom, setZoom] = useState<number | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const [back, setBack] = useState<"" | "light" | "dark">("");
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fit = size && room.w ? Math.min(1, (room.w - 48) / size.w, (room.h - 48) / size.h) || 1 : 1;
  const shown = zoom ?? fit;
  const step = useCallback((dir: number) => setZoom((z) => {
    const now = z ?? fit;
    return dir > 0 ? ZOOMS.find((v) => v > now * 1.01) ?? ZOOMS[ZOOMS.length - 1] : [...ZOOMS].reverse().find((v) => v < now * 0.99) ?? ZOOMS[0];
  }), [fit]);
  // The wheel zooms (not the page: the listener has to be able to stop it).
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => { if (!e.deltaY) return; e.preventDefault(); step(e.deltaY < 0 ? 1 : -1); };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [step]);
  const keys = (e: React.KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key === "+" || e.key === "=") { e.preventDefault(); step(1); }
    else if (e.key === "-") { e.preventDefault(); step(-1); }
    else if (e.key === "0") { e.preventDefault(); setZoom(null); }
  };
  return (
    <div className={`cs-canvas${back ? ` ${back}` : ""}`} tabIndex={0} onKeyDown={keys}>
      <div className="cs-canvas-in" ref={box}>
        <img src={src} alt={alt} draggable={false} className={zoom == null ? "fit" : ""} title={zoom == null ? "Click for its real size" : "Click to make it fit"}
          style={size ? { width: Math.max(1, Math.round(size.w * shown)), height: Math.max(1, Math.round(size.h * shown)), imageRendering: shown >= 3 ? "pixelated" : undefined } : { maxWidth: "calc(100% - 48px)", maxHeight: "calc(100% - 48px)" }}
          onLoad={(e) => { const w = e.currentTarget.naturalWidth || 300, h = e.currentTarget.naturalHeight || 150; setSize({ w, h }); onSize?.(w, h); }} onError={onError}
          onClick={() => setZoom(zoom == null ? 1 : null)} />
      </div>
      <div className="cs-canvas-tools">
        {ground && <>
          <button type="button" className={`icon-btn${back === "light" ? " on" : ""}`} aria-pressed={back === "light"} title="On a light ground (again: back to the squares)" onClick={() => setBack(back === "light" ? "" : "light")}><Sun /></button>
          <button type="button" className={`icon-btn${back === "dark" ? " on" : ""}`} aria-pressed={back === "dark"} title="On a dark ground (again: back to the squares)" onClick={() => setBack(back === "dark" ? "" : "dark")}><Moon /></button>
          <i />
        </>}
        <div className="seg">
          <button type="button" className={zoom == null ? "on" : ""} title="As big as fits (Ctrl+0)" onClick={() => setZoom(null)}>Fit</button>
          <button type="button" className={zoom === 1 ? "on" : ""} title="Its real size, a dot of the picture for a dot of the screen" onClick={() => setZoom(1)}>1:1</button>
        </div>
        <button type="button" className="icon-btn" title="Smaller (Ctrl+−, or the wheel)" disabled={shown <= ZOOMS[0]} onClick={() => step(-1)}><Minus /></button>
        <span className="cs-zoom" title="How big it's shown">{Math.round(shown * 100)}%</span>
        <button type="button" className="icon-btn" title="Bigger (Ctrl++, or the wheel)" disabled={shown >= ZOOMS[ZOOMS.length - 1]} onClick={() => step(1)}><Plus /></button>
      </div>
    </div>
  );
}

/** A picture file (png, jpg, gif, webp…), shown as the picture. `v`: a number that changes when the file does. */
export function ImageView({ root, path, v, onSize }: { root: string; path: string; v: number; onSize: (w: number, h: number) => void }) {
  const [bad, setBad] = useState(0);
  if (bad === v) return <div className="cs-none warn"><TriangleAlert /><span>This picture can't be shown. It may be damaged, or the server isn't answering.</span><button type="button" className="btn small" onClick={() => setBad(-1)}><RefreshCw /> Try again</button></div>;
  return <Canvas key={bad} src={rawUrl(root, path, v)} alt={path} onSize={onSize} onError={() => setBad(v)} />;
}

/** The picture an SVG's text draws, beside the text. It's given to an <img> as an address made of the text, never put
 *  into the page, so nothing in it runs. While the text is being typed and isn't a picture, the last one that was stays. */
export function SvgSide({ text, name }: { text: string; name: string }) {
  const src = useMemo(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`, [text]);
  const [good, setGood] = useState(src);
  const [bad, setBad] = useState(false);
  // (Tried out of sight first: a text that isn't a picture yet doesn't blank the one that's shown.)
  useEffect(() => {
    let on = true;
    const img = new Image();
    img.onload = () => { if (on) { setGood(src); setBad(false); } };
    img.onerror = () => { if (on) setBad(true); };
    img.src = src;
    return () => { on = false; };
  }, [src]);
  return (
    <div className="cs-sideview">
      <Canvas src={good} alt={name} ground />
      {bad && <div className="cs-sideview-note"><TriangleAlert /> This isn't a picture as it stands (the last one that was is shown).</div>}
    </div>
  );
}

/** Markdown as it reads, beside its text: the chat's look. */
export function MarkdownSide({ text }: { text: string }) {
  // (The lines on top of a file between two "---" are its label, not its text.)
  const body = useMemo(() => { const end = text.startsWith("---") ? text.indexOf("\n---", 3) : -1; return end < 0 ? text : text.slice(text.indexOf("\n", end + 1) + 1); }, [text]);
  return <div className="cs-sideview"><div className="cs-read md"><Markdown remarkPlugins={[remarkGfm]} components={{ a: ({ node: _node, ...p }) => <a {...p} target="_blank" rel="noreferrer" /> }}>{body}</Markdown></div></div>;
}

/** What a page inside the preview tells this one: a link to another of the folder's pages was clicked (`go`, the
 *  page's path in the folder), or how far down it's scrolled now. */
interface SiteNote { type: "code-site"; go?: string; scroll?: number }
/** A few lines put on top of a previewed page (as the chat's own previews do): links to the folder's other pages are
 *  told to the frame's owner instead of followed, so the address, Back and Forward know where the preview is; links to
 *  the web open in a tab of their own; and the page says how far it's scrolled, and goes back there after a reload. */
const helper = (site: string, page: string) => `<base href="${page.replace(/"/g, "%22")}"><script>(function(){var B=${JSON.stringify(site)};
addEventListener("click",function(e){if(e.defaultPrevented||e.button||e.ctrlKey||e.metaKey||e.shiftKey)return;var a=e.target&&e.target.closest&&e.target.closest("a[href]");if(!a||a.hasAttribute("download"))return;
var u;try{u=new URL(a.getAttribute("href"),document.baseURI)}catch(x){return}
if(u.href.indexOf(B)!==0){if(/^https?:/.test(u.protocol)){e.preventDefault();window.open(u.href,"_blank","noopener")}return}
var h=new URL(document.baseURI);if(u.pathname===h.pathname&&u.search===h.search){e.preventDefault();var t=u.hash?document.getElementById(decodeURIComponent(u.hash.slice(1))):null;if(t)t.scrollIntoView();else scrollTo(0,0);return}
if(a.target==="_blank")return;e.preventDefault();parent.postMessage({type:"code-site",go:u.href.slice(B.length)},"*")},true);
var s;addEventListener("scroll",function(){clearTimeout(s);s=setTimeout(function(){parent.postMessage({type:"code-site",scroll:scrollY},"*")},120)},true);
addEventListener("message",function(e){if(e.data&&e.data.type==="code-site-scroll")scrollTo(0,e.data.y)});})();</` + `script>`;
/** A page's text with the helper in it: at the start of its head (or where a head would be). */
function withHelper(html: string, site: string, page: string): string {
  const add = helper(site, page), at = /<head[^>]*>/i.exec(html) || /<html[^>]*>/i.exec(html) || /<!doctype[^>]*>/i.exec(html);
  return at ? html.slice(0, at.index + at[0].length) + add + html.slice(at.index + at[0].length) : add + html;
}

/** The folder's pages as a browser shows them: a frame holding the page the server serves for the folder, shut off
 *  from this page (a sandbox without same-origin: scripts run, but reach nothing of Archmarshal), with back, forward,
 *  reload and an address field. What the page links by relative paths comes from the folder. `n`: a number that changes
 *  when files of the folder changed; the page is then loaded again, and scrolled to where it was. */
export function WebView({ root, path, n, onPath }: { root: string; /** The page, relative to the folder. */ path: string; n: number; onPath: (path: string) => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  /** The page that is shown: the frame's content (`doc`: its text with the helper; else `src`, for what isn't a page). */
  const [page, setPage] = useState<{ n: number; doc?: string; src: string } | null>(null);
  const [error, setError] = useState("");
  /** The pages gone to, and which of them is shown. */
  const [trail, setTrail] = useState<{ list: string[]; at: number }>({ list: [path], at: 0 });
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const scroll = useRef(0), asked = useRef(path), seq = useRef(0), first = useRef(true);
  const shown = trail.list[trail.at] || path;
  /** Loads the page (again). The folder's address is asked for first, as it's gone after the server started anew. */
  const load = useCallback(async (at: string) => {
    const mine = ++seq.current;
    setBusy(true); setError("");
    try {
      const base = await getSite(root), [file, rest = ""] = at.split(/(?=[?#])/, 2), tail = at.slice(file.length);
      const src = `${base}${file.split("/").map(encodeURIComponent).join("/")}${tail || rest}`;
      const res = await fetch(src.split("#")[0]);
      if (mine !== seq.current) return;
      if (!res.ok) throw new Error(res.status === 404 ? `There is no "${file}" in the folder.` : (await res.json().catch(() => null))?.error || `${res.status} ${res.statusText}`);
      const html = /html/i.test(res.headers.get("content-type") || "") ? await res.text() : null;
      if (mine !== seq.current) return;
      const site = new URL(base, location.href).href, full = new URL(src, location.href).href;
      setPage({ n: mine, src, doc: html == null ? undefined : withHelper(html, site, full) });
    } catch (e) { if (mine === seq.current) { setBusy(false); setError(/failed to fetch/i.test((e as Error).message) ? "The server isn't answering. It may be starting again." : (e as Error).message || "The preview couldn't be shown."); } }
  }, [root]);
  const go = useCallback((to: string) => {
    const next = to.trim().replace(/\\/g, "/").replace(/^\.?\/+/, "") || "index.html";
    setTrail((t) => (t.list[t.at] === next ? t : { list: [...t.list.slice(0, t.at + 1), next], at: t.at + 1 }));
    scroll.current = 0; load(next);
  }, [load]);
  useEffect(() => { load(asked.current); }, [load]);
  // Asked for another page from outside (the Preview button on another file).
  useEffect(() => { if (path !== asked.current) { asked.current = path; go(path); } }, [path, go]);
  useEffect(() => { asked.current = shown; onPath(shown); }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  // Files changed: the page is loaded again (it stays where it's scrolled to).
  useEffect(() => { if (first.current) { first.current = false; return; } load(asked.current); }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  // What the page says: a link to another of the folder's pages was clicked, or how far it's scrolled.
  useEffect(() => {
    const heard = (e: MessageEvent) => {
      const d = e.data as SiteNote | null;
      if (e.source !== frame.current?.contentWindow || !d || d.type !== "code-site") return;
      if (typeof d.scroll === "number") scroll.current = d.scroll;
      if (typeof d.go === "string") { let to = d.go; try { to = decodeURI(d.go); } catch { /* as it is */ } go(to); }
    };
    window.addEventListener("message", heard);
    return () => window.removeEventListener("message", heard);
  }, [go]);
  const step = (by: number) => { const at = clamp(trail.at + by, 0, trail.list.length - 1); setTrail((t) => ({ ...t, at })); scroll.current = 0; load(trail.list[at]); };
  const loaded = () => { setBusy(false); if (scroll.current) frame.current?.contentWindow?.postMessage({ type: "code-site-scroll", y: scroll.current }, "*"); };
  return (
    <div className="cs-web">
      <div className="cs-web-bar">
        <button type="button" className="icon-btn" title="The page before" disabled={trail.at < 1} onClick={() => step(-1)}><ArrowLeft /></button>
        <button type="button" className="icon-btn" title="The page after" disabled={trail.at >= trail.list.length - 1} onClick={() => step(1)}><ArrowRight /></button>
        <button type="button" className="icon-btn" title="Load the page again (it does by itself when files change)" onClick={() => load(shown)}>{busy ? <LoaderCircle className="spin" /> : <RefreshCw />}</button>
        <input className="cs-web-at" spellCheck={false} aria-label="The page shown, by its path in the folder" title="The page shown, by its path in the folder. Type another and press Enter." value={typed ?? shown}
          onChange={(e) => setTyped(e.target.value)} onFocus={(e) => e.currentTarget.select()} onBlur={() => setTyped(null)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); go(e.currentTarget.value); setTyped(null); e.currentTarget.blur(); } if (e.key === "Escape") { setTyped(null); e.currentTarget.blur(); } }} />
        <a className="icon-btn" title="Open the page in a browser tab" href={page?.src || undefined} target="_blank" rel="noreferrer" aria-disabled={!page}><ExternalLink /></a>
      </div>
      {error ? <div className="cs-none warn"><TriangleAlert /><span>{error}</span><button type="button" className="btn small" onClick={() => load(shown)}><RefreshCw /> Try again</button></div>
        : !page ? <div className="cs-none"><LoaderCircle className="spin" /> Starting the preview…</div>
        : <iframe key={page.n} ref={frame} className="cs-web-frame" title={`Preview of ${shown}`} sandbox="allow-scripts allow-forms allow-popups" onLoad={loaded} {...(page.doc != null ? { srcDoc: page.doc } : { src: page.src })} />}
    </div>
  );
}
