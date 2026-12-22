// The bar above a web preview: back, forward, reload, the page's address (typed to go there) and opening it in a tab.
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, ExternalLink, LoaderCircle, RefreshCw } from "lucide-react";

export function WebBar({
  trail,
  step,
  busy,
  reload,
  typed,
  setTyped,
  shown,
  go,
  src,
  site,
}: {
  trail: { list: string[]; at: number };
  step: (by: number) => void;
  busy: boolean;
  reload: () => void;
  typed: string | null;
  setTyped: (s: string | null) => void;
  shown: string;
  go: (to: string) => void;
  src: string | undefined;
  /** Any address (SiteView.tsx), not a page of the folder. */
  site?: boolean;
}) {
  const { t } = useTranslation("code");
  return (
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
      <button type="button" className="icon-btn" title={t("previews.web.reload")} onClick={reload}>
        {busy ? <LoaderCircle className="spin" /> : <RefreshCw />}
      </button>
      <input
        className="cs-web-at"
        spellCheck={false}
        aria-label={site ? t("site.address") : t("previews.web.pathAria")}
        placeholder={site ? t("site.placeholder") : undefined}
        autoFocus={site && !shown}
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
        href={src || undefined}
        target="_blank"
        rel="noreferrer"
        aria-disabled={!src}
      >
        <ExternalLink />
      </a>
    </div>
  );
}
