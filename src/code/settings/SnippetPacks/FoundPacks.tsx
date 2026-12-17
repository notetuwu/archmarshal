// What a search of Open VSX found: a row for each pack (a click looks inside it), and Show more.
import { useTranslation } from "react-i18next";
import { LoaderCircle, Star } from "lucide-react";
import { formatNumber } from "../../../i18n/format";
import { PackLook } from "./PackLook";
import type { Packs } from "./useSnippetPacks";

export function FoundPacks({ s, installed }: { s: Packs; installed: Set<string> }) {
  const { t } = useTranslation("codeTools");
  const { looks, open, look, busy, find, asked } = s;
  const found = s.found!;
  return found.results.length ? (
    <div className="box links">
      <div className="rows">
        {found.results.map((r) => {
          const l = looks[r.id],
            isOpen = open === r.id,
            have = installed.has(r.id);
          return (
            <div className="snip-found" key={r.id}>
              <button
                type="button"
                className={`snip-pack find${isOpen ? " on" : ""}`}
                aria-expanded={isOpen}
                title={isOpen ? undefined : t("packs.lookTip")}
                onClick={() => look(r.id)}
              >
                <span className="snip-what">
                  <span>
                    <b>{r.title}</b> <small>{t("packs.by", { publisher: r.publisher })}</small>
                  </span>
                  {r.description && <small className="snip-desc">{r.description}</small>}
                  <small>
                    {t("packs.downloads", {
                      count: r.downloads,
                      n: formatNumber(r.downloads, { notation: "compact" }),
                    })}
                    {r.rating != null ? (
                      <>
                        {" "}
                        · <Star className="snip-star" />{" "}
                        {t("packs.rating", {
                          rating: formatNumber(r.rating, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
                          count: r.reviews,
                        })}
                      </>
                    ) : null}
                    {r.deprecated ? ` · ${t("packs.deprecated")}` : ""}
                  </small>
                </span>
                {have ? (
                  <span className="state up">{t("packs.installedState")}</span>
                ) : (
                  <span className="link-btn">{isOpen ? t("packs.hide") : t("packs.look")}</span>
                )}
              </button>
              {isOpen && <PackLook id={r.id} l={l} s={s} installed={installed} />}
            </div>
          );
        })}
        {found.results.length < found.total && (
          <div className="snip-more">
            <button className="btn small" disabled={!!busy} onClick={() => find(asked, true)}>
              {busy === "more" ? (
                <>
                  <LoaderCircle className="spin" /> {t("history.loadingShort")}
                </>
              ) : (
                t("git.group.showMore", { count: found.total - found.results.length })
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  ) : (
    <div className="box">
      <p className="empty">{t("packs.noResults", { query: asked })}</p>
    </div>
  );
}
