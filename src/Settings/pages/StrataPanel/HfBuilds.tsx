// Builds others made of the family Strata runs, on Hugging Face: suggested ones and repositories typed in, each
// repository's files with their size, got by Archmarshal and run as Strata's own.
import { useTranslation } from "react-i18next";
import { Download, Play, Search } from "lucide-react";
import { post } from "../../../api";
import { formatNumber } from "../../../i18n/format";
import { pct, share } from "../../../strataWords";
import type { Strata } from "./state";
import type { FindState } from "./useFindState";
import { same } from "./words";

interface Props {
  s: Strata;
  f: FindState;
}

export function HfBuilds({ s, f: { hf, hfOpen, setHfOpen, listHf, toggleHf, repoTyped, setRepoTyped } }: Props) {
  const { t } = useTranslation("settings");
  const { info, job, working, paused, dl, act } = s;
  return (
    <>
      {/* Builds others made of the family Strata runs, got from Hugging Face by Archmarshal and run as Strata's own. */}
      <span className="sub">{t("strata.hf.title")}</span>
      <span className="muted small">{t("strata.hf.about")}</span>
      <div className="rows">
        {[
          ...info.suggested,
          ...Object.keys(hf)
            .filter((r) => !info.suggested.some((x) => x.repo === r))
            .map((repo) => ({ repo, title: repo.split("/")[1], about: repo })),
        ].map((g) => {
          const files = hf[g.repo],
            isOpen =
              hfOpen.includes(g.repo) ||
              (!!job && !!files && Array.isArray(files) && files.some((f) => same(f.label, job.model)));
          return (
            <div className="lib" key={g.repo}>
              <div className="src">
                <b>{g.title}</b>
                <button
                  className="link-btn"
                  style={{ gridRow: "1 / span 2", gridColumn: 2 }}
                  onClick={() => toggleHf(g.repo)}
                >
                  {isOpen ? t("hideSizes") : t("sizes")}
                </button>
                <small>
                  {[g.about, info.customs.some((c) => c.repo === g.repo) ? t("installed") : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </div>
              {isOpen && files === "loading" && (
                <div className="src size">
                  <span className="muted small">{t("strata.hf.listing")}</span>
                </div>
              )}
              {isOpen && files && typeof files === "object" && "error" in files && (
                <div className="src size">
                  <span className="warn small">{files.error}</span>
                </div>
              )}
              {isOpen &&
                Array.isArray(files) &&
                files.map((f) => {
                  const gb = f.size / 1e9,
                    card = info.gpu?.memGb || 0,
                    ours = (working || paused) && !!job && same(job.model, f.label);
                  return (
                    <div className="src size" key={f.file}>
                      <span>{f.quant}</span>
                      {ours && dl ? (
                        <span className={`state ${paused ? "" : "busy"} strata-row-state`}>
                          {paused ? t("strata.pausedAt", { pct: pct(share(dl)) }) : pct(share(dl))}
                        </span>
                      ) : f.here ? (
                        <span className="row" style={{ flexWrap: "nowrap" }}>
                          <button
                            className="btn small"
                            disabled={working || !info.managed}
                            onClick={() => act(() => post("/api/strata/hf/get", { repo: g.repo, file: f.file }))}
                          >
                            <Play /> {t("strata.run")}
                          </button>
                        </span>
                      ) : (
                        <span className="row" style={{ flexWrap: "nowrap" }}>
                          <button
                            className="btn small"
                            disabled={working || !info.managed}
                            title={t("strata.getTip")}
                            onClick={() => act(() => post("/api/strata/hf/get", { repo: g.repo, file: f.file }))}
                          >
                            <Download /> {t("strata.get")}
                          </button>
                        </span>
                      )}
                      <small className={card && gb > card ? "warn" : ""}>
                        {[
                          t("strata.download.size", {
                            size: formatNumber(gb, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
                          }),
                          card
                            ? gb <= card * 0.92
                              ? t("strata.fit.fits")
                              : t("strata.hf.partRam")
                            : t("strata.fit.runs"),
                        ].join(" · ")}
                      </small>
                    </div>
                  );
                })}
            </div>
          );
        })}
      </div>
      <form
        className="search-box"
        onSubmit={(e) => {
          e.preventDefault();
          const r = repoTyped
            .trim()
            .replace(/^https?:\/\/huggingface\.co\//i, "")
            .replace(/\/+$/, "");
          if (r) {
            setHfOpen((all) => [...new Set([...all, r])]);
            listHf(r);
            setRepoTyped("");
          }
        }}
      >
        <Search />
        <input
          value={repoTyped}
          onChange={(e) => setRepoTyped(e.target.value)}
          placeholder={t("strata.hf.placeholder")}
          spellCheck={false}
        />
      </form>
    </>
  );
}
