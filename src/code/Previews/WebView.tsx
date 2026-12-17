// The folder's pages as a browser shows them, in a pane of their own (the bar with back, forward, reload and the
// address is WebBar.tsx; the script put on top of each page is site-helper.ts).
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoaderCircle, RefreshCw, TriangleAlert } from "lucide-react";
import { friendly, getSite } from "../files";
import { clamp } from "./zoom";
import { withHelper, type SiteNote } from "./site-helper";
import { WebBar } from "./WebBar";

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
      <WebBar
        trail={trail}
        step={step}
        busy={busy}
        reload={() => load(shown)}
        typed={typed}
        setTyped={setTyped}
        shown={shown}
        go={go}
        src={page?.src}
      />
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
