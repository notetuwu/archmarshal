// Settings → Updates, the update log: every version up to this one on a timeline, newest first, each folding out,
// those new since the update marked.
import { useState } from "react";
import { ChevronDown, ExternalLink } from "lucide-react";
import changelog from "virtual:changelog";
import { compareVersions, type Change, type Release } from "../../../shared/update";
import { useTranslation } from "react-i18next";
import { formatDateTime } from "../../i18n/format";

export const RELEASES = "https://github.com/notetuwu/archmarshal/releases";
const date = (iso: string) =>
  iso
    ? formatDateTime(new Date(`${iso}T00:00:00Z`), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    : "";

/** One change: its introduction and its points, under their small headings. */
const Points = ({ c }: { c: Change }) => (
  <>
    {c.intro && <p>{c.intro}</p>}
    {c.groups.map((g, k) => (
      <div key={k}>
        {g.head && <h5>{g.head}</h5>}
        <ul>
          {g.points.map((p, n) => (
            <li key={n}>{p}</li>
          ))}
        </ul>
      </div>
    ))}
  </>
);

/** The update log: newest first; those new since the update (else the newest) start unfolded. */
export function UpdateLog({ version, from }: { version: string; from: string | null }) {
  const { t } = useTranslation("settings");
  const all = changelog as Release[];
  const isNew = (v: string) =>
    from !== null && (from ? compareVersions(v, from) > 0 && compareVersions(v, version) <= 0 : v === version);
  const fresh = all.filter((r) => isNew(r.version));
  const [open, setOpen] = useState<Set<string>>(
    () => new Set((fresh.length ? fresh : all.slice(0, 1)).map((r) => r.version)),
  );
  const allOpen = all.length > 0 && all.every((r) => open.has(r.version));
  const toggle = (v: string, on: boolean) =>
    setOpen((o) => {
      const n = new Set(o);
      if (on) n.add(v);
      else n.delete(v);
      return n;
    });
  return (
    <div className="box log-card">
      <div className="log-bar">
        <b>{t("updates.log")}</b>
        {all.length > 0 && (
          <>
            <span className="muted small">{t("updates.versions", { count: all.length })}</span>
            <button
              type="button"
              className="link-btn"
              onClick={() => setOpen(allOpen ? new Set() : new Set(all.map((r) => r.version)))}
            >
              {allOpen ? t("updates.collapseAll") : t("updates.expandAll")}
            </button>
          </>
        )}
      </div>
      {!all.length ? (
        <p className="muted">
          {t("updates.noHistory")}{" "}
          <a className="link-btn" href={RELEASES} target="_blank" rel="noreferrer">
            {t("updates.releasesOnGitHub")} <ExternalLink />
          </a>
        </p>
      ) : (
        <ol className="log">
          {all.map((r) => {
            const one = r.changes.length === 1,
              mark = `${isNew(r.version) ? " new" : ""}${r.version === version ? " current" : ""}`;
            const head = (
              <span className="log-head">
                <span className="log-top">
                  <span className="log-version">{r.version}</span>
                  {isNew(r.version) && <span className="log-badge new">{t("updates.new")}</span>}
                  {r.version === version && <span className="log-badge">{t("installed")}</span>}
                  <span className="log-date">{date(r.date)}</span>
                </span>
                <span className="log-title">
                  {r.changes[0]?.subject || t("updates.smallFixes")}
                  {r.changes.length > 1 && (
                    <span className="muted"> {t("updates.more", { count: r.changes.length - 1 })}</span>
                  )}
                </span>
              </span>
            );
            // (A single change is already named in the head: with nothing more to it, there's nothing to fold out.)
            const more = !one ? r.changes.length > 0 : !!(r.changes[0].intro || r.changes[0].groups.length);
            return (
              <li key={r.version} className={`log-item${mark}`}>
                {more ? (
                  <details
                    open={open.has(r.version)}
                    onToggle={(e) => {
                      const on = (e.currentTarget as HTMLDetailsElement).open;
                      if (on !== open.has(r.version)) toggle(r.version, on);
                    }}
                  >
                    <summary>
                      {head}
                      <ChevronDown className="log-chev" />
                    </summary>
                    <div className="log-body">
                      {r.changes.map((c, i) => (
                        <div key={i}>
                          {!one && <h4>{c.subject}</h4>}
                          <Points c={c} />
                        </div>
                      ))}
                    </div>
                  </details>
                ) : (
                  <div className="log-plain">{head}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
