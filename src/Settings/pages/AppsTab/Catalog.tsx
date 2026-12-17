// Settings → Apps, the catalog: the apps the portal knows where to get, installed from their GitHub page.
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, ExternalLink, RotateCw, TriangleAlert } from "lucide-react";
import { api, post } from "../../../api";
import { AppIcon } from "../../../icons";
import type { Known } from "./words";

/** The apps that can be installed from their GitHub page: downloaded, built, added to the list and started. */
export function Catalog({ onChanged }: { brand: string; onChanged: () => void }) {
  const { t } = useTranslation("settings");
  const [list, setList] = useState<Known[] | null>(null);
  const load = useCallback(
    () =>
      api<Known[]>("/api/apps/catalog")
        .then(setList)
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  const busy = !!list?.some((a) => a.job && !a.job.done);
  const changed = useRef(onChanged);
  changed.current = onChanged;
  // While one installs: look every second; when it's done, the list of apps is read again (it was added).
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(load, 1000);
    return () => {
      clearInterval(timer);
      changed.current();
    };
  }, [busy, load]);
  if (!list?.length) return null;
  const act = (a: Known, action: "install" | "update") =>
    post<Known[]>(`/api/apps/catalog/${action}`, { id: a.id })
      .then(setList)
      .catch(() => {});
  return (
    <>
      <h2>{t("apps.catalog.title")}</h2>
      <div className="box">
        <p className="lead">{t("apps.catalog.lead")}</p>
        <div className="rows">
          {list.map((a) => {
            const going = !!a.job && !a.job.done;
            return (
              <div className="src" key={a.id}>
                <b>
                  <AppIcon name={a.icon} /> {a.name}
                </b>
                <span className="row" style={{ gridRow: "1 / span 2", gridColumn: 2, flexWrap: "nowrap" }}>
                  {going ? (
                    <span className="muted">
                      <span className="sx-spin" /> {a.job!.step}
                    </span>
                  ) : a.installed ? (
                    <>
                      <span className="state up">{t("installed")}</span>
                      <button className="btn small" onClick={() => act(a, "update")}>
                        <RotateCw /> {t("apps.catalog.update")}
                      </button>
                    </>
                  ) : a.added ? (
                    <span className="state up">{t("apps.catalog.added")}</span>
                  ) : (
                    <button className="btn primary small" onClick={() => act(a, "install")}>
                      <Download /> {t("common:actions.install")}
                    </button>
                  )}
                </span>
                <small>{a.description}</small>
                <small>
                  <a className="link-btn" href={a.repo} target="_blank" rel="noreferrer">
                    {a.repo.replace("https://", "")} <ExternalLink />
                  </a>
                  {a.installed
                    ? ` · ${t("apps.catalog.inDir", { dir: a.dir })}`
                    : a.added
                      ? ` · ${t("apps.catalog.ownCopy")}`
                      : ""}
                </small>
                {going && a.job!.log.length > 0 && (
                  <pre className="log" style={{ gridColumn: "1 / -1" }}>
                    {a.job!.log.join("\n")}
                  </pre>
                )}
                {a.job?.done && a.job.error && (
                  <span className="warn" style={{ gridColumn: "1 / -1", whiteSpace: "pre-wrap" }}>
                    <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {a.job.error}
                  </span>
                )}
                {a.job?.done && !a.job.error && (
                  <span className="muted" style={{ gridColumn: "1 / -1" }}>
                    {a.job.step}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
