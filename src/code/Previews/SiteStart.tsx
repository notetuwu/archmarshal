// A new browser tab, before it has an address: the dev servers that answer on this computer, on the ports they use.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Globe, RefreshCw } from "lucide-react";
import { answers, hereToo, isOwn } from "../sites";

/** Vite, Next, Angular, Astro, Storybook, Parcel, Python, Jupyter and the like. */
const PORTS = [5173, 5174, 5175, 4173, 3000, 3001, 3002, 4200, 4321, 5000, 6006, 1234, 8000, 8080, 8081, 8888];

export function SiteStart({ go }: { go: (to: string) => void }) {
  const { t } = useTranslation("code");
  const [found, setFound] = useState<string[]>([]);
  const [looking, setLooking] = useState(0);
  useEffect(() => {
    if (!hereToo()) return;
    let over = false;
    setFound([]);
    for (const p of PORTS) {
      const url = `http://localhost:${p}/`;
      if (isOwn(url)) continue;
      void answers(url).then((ok) => ok && !over && setFound((f) => [...f, url]));
    }
    return () => {
      over = true;
    };
  }, [looking]);
  const inOrder = PORTS.map((p) => `http://localhost:${p}/`).filter((u) => found.includes(u));
  return (
    <div className="ins-none">
      <Globe className="ins-none-ico" />
      <b>{t("site.start")}</b>
      {hereToo() && (
        <div className="cs-recent">
          <div className="menu-head">{inOrder.length ? t("site.running") : t("site.none")}</div>
          {inOrder.map((u) => (
            <button type="button" key={u} className="cs-recent-row" onClick={() => go(u)}>
              <Globe />
              <span>
                <b>{new URL(u).host}</b>
              </span>
            </button>
          ))}
          <button type="button" className="cs-recent-row" onClick={() => setLooking((n) => n + 1)}>
            <RefreshCw />
            <span>{t("site.lookAgain")}</span>
          </button>
        </div>
      )}
    </div>
  );
}
