// A browser tab among the files: any address, a dev server on this computer most of all. The page is in a frame of its
// own that can't leave it; where it's gone to inside is its own affair (a page of another address can't be looked
// into), so back and forward go between the addresses typed here.
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoaderCircle } from "lucide-react";
import { answers, hereToo, isLocal, isOwn, siteName, siteUrl } from "../sites";
import { SiteStart } from "./SiteStart";
import { WebBar } from "./WebBar";

const MAY =
  "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-pointer-lock";

export function SiteView({ url, onUrl }: { url: string; onUrl: (url: string) => void }) {
  const { t } = useTranslation("code");
  const [trail, setTrail] = useState({ list: url ? [url] : [], at: url ? 0 : -1 });
  const [typed, setTyped] = useState<string | null>(null);
  const [wrong, setWrong] = useState("");
  /** The frame: a new number loads the page again. `up`: something answers there (until then it's asked again). */
  const [n, setN] = useState(0);
  const [up, setUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const shown = trail.list[trail.at] || "";
  const go = useCallback((to: string) => {
    const next = siteUrl(to);
    setWrong(next || !to.trim() ? "" : to.trim());
    if (!next) return;
    setTrail((x) => (x.list[x.at] === next ? x : { list: [...x.list.slice(0, x.at + 1), next], at: x.at + 1 }));
    setN((x) => x + 1);
  }, []);
  // Asked for another page from outside (a link in the terminal).
  const told = useRef(url);
  useEffect(() => {
    if (url && url !== told.current) {
      told.current = url;
      go(url);
    }
  }, [url, go]);
  useEffect(() => {
    if (shown && shown !== told.current) {
      told.current = shown;
      onUrl(shown);
    }
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  const why = !shown ? "" : isOwn(shown) ? t("site.own") : isLocal(shown) && !hereToo() ? t("site.elsewhere") : "";
  // Nothing answers yet: asked again until the server is up.
  useEffect(() => {
    setUp(false);
    if (!shown || why) return setBusy(false);
    let over = false,
      again = 0;
    setBusy(true);
    const ask = () =>
      void answers(shown).then((ok) => {
        if (over) return;
        if (ok) return setUp(true);
        setBusy(false);
        again = window.setTimeout(ask, 2000);
      });
    ask();
    return () => {
      over = true;
      clearTimeout(again);
    };
  }, [shown, n, why]);
  return (
    <div className="cs-web">
      <WebBar
        trail={trail}
        step={(by) => setTrail((x) => ({ ...x, at: Math.min(x.list.length - 1, Math.max(0, x.at + by)) }))}
        busy={busy}
        reload={() => setN((x) => x + 1)}
        typed={typed}
        setTyped={setTyped}
        shown={shown}
        go={go}
        src={shown || undefined}
        site
      />
      {wrong ? (
        <div className="cs-none warn">
          <span>{t("site.notAnAddress", { typed: wrong })}</span>
        </div>
      ) : !shown ? (
        <SiteStart go={go} />
      ) : why ? (
        <div className="cs-none">
          <span>{why}</span>
        </div>
      ) : up ? (
        <iframe
          key={`${shown} ${n}`}
          className="cs-web-frame"
          title={siteName(shown)}
          src={shown}
          sandbox={MAY}
          allow="clipboard-read; clipboard-write; fullscreen"
          onLoad={() => setBusy(false)}
        />
      ) : (
        <div className="cs-none">
          <LoaderCircle className="spin" />
          <span>{busy ? t("site.opening") : t("site.waiting", { host: siteName(shown) })}</span>
        </div>
      )}
    </div>
  );
}
