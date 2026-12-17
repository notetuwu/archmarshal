// Strata's catalog on the Find tab, a family at a time, narrowed by what's typed: each family's sizes and how each
// suits this computer.
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../../i18n/format";
import { GetButton } from "./GetButton";
import type { Strata } from "./state";
import type { Model } from "./types";
import type { FindState } from "./useFindState";
import { fitOf } from "./words";

export function CatalogList({ s, f: { find, open, setOpen } }: { s: Strata; f: FindState }) {
  const { t } = useTranslation("settings");
  const { info, job, working, paused, isJob } = s;
  // The browser: Strata's catalog a family at a time, narrowed by what's typed.
  const found = find.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (m: Model) =>
    found.every((w) => `${m.familyTitle} ${m.family} ${m.model} ${m.about}`.toLowerCase().includes(w));
  // First the family being got now, then those with a model installed, then Qwen4 (the newest), then Strata's order.
  const rank = (list: Model[]) =>
    (working || paused) && job?.family === list[0].family
      ? 0
      : list.some((m) => m.installed)
        ? 1
        : list[0].family.startsWith("qwen4")
          ? 2
          : 3;
  const families = [...new Set(info.catalog.map((m) => m.family))]
    .map((f) => info.catalog.filter((m) => m.family === f))
    .filter((list) => list.some(matches))
    .sort((a, b) => rank(a) - rank(b));
  return (
    <div className="rows">
      {families.map((list) => {
        const f = list[0],
          shown = list.filter(matches),
          isOpen = open.includes(f.family) || found.length > 0 || ((working || paused) && job?.family === f.family),
          sizes = list.map((m) => m.sizeGb).filter(Boolean);
        return (
          <div className="lib" key={f.family}>
            <div className="src">
              <b>{f.familyTitle}</b>
              <button
                className="link-btn"
                style={{ gridRow: "1 / span 2", gridColumn: 2 }}
                onClick={() =>
                  setOpen((all) => (all.includes(f.family) ? all.filter((x) => x !== f.family) : [...all, f.family]))
                }
              >
                {isOpen ? t("hideSizes") : t("sizes")}
              </button>
              <small>
                {[
                  t("strata.family.sizes", { count: list.length }),
                  sizes.length
                    ? sizes.length > 1
                      ? t("strata.family.range", {
                          min: formatNumber(Math.min(...sizes), { maximumFractionDigits: 0 }),
                          max: formatNumber(Math.max(...sizes), { maximumFractionDigits: 0 }),
                        })
                      : t("strata.gb", { size: formatNumber(sizes[0], { maximumFractionDigits: 0 }) })
                    : "",
                  list.some((m) => m.installed) ? t("installed") : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </div>
            {isOpen &&
              shown.map((m) => {
                const fit = fitOf(m, info.gpu?.memGb || 0);
                return (
                  <div className="src size" key={m.id}>
                    <span>{m.model}</span>
                    {m.installed && !((working || paused) && isJob(m.family, m.model)) ? (
                      <span className="state up">{t("installed")}</span>
                    ) : (
                      <GetButton s={s} family={m.family} model={m.model} have={false} />
                    )}
                    <small className={fit[1] ? "warn" : ""}>
                      {[
                        m.sizeGb
                          ? t("strata.download.size", {
                              size: formatNumber(m.sizeGb, {
                                minimumFractionDigits: 1,
                                maximumFractionDigits: 1,
                              }),
                            })
                          : "",
                        fit[0],
                        m.recommended ? t("strata.recommended") : "",
                        m.experimental ? t("strata.experimental") : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                    <small>{m.about}</small>
                  </div>
                );
              })}
          </div>
        );
      })}
      {!families.length && (
        <div className="src">
          <span className="muted">{t("strata.noMatch")}</span>
        </div>
      )}
    </div>
  );
}
