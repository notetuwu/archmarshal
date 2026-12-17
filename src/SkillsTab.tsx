// Settings → Skills: instructions for particular kinds of task, in the open "Agent Skills" form (a folder with a
// SKILL.md). The ones here with a switch each, and the ones a GitHub repository offers, to install with a click
// (server/skills.ts). The chat reads a skill when a request fits it (Agent mode).
import { askConfirm } from "./Ask";
import { useCallback, useEffect, useState } from "react";
import { Download, ExternalLink, LoaderCircle, Plus, RefreshCw, Trash2, TriangleAlert, X } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { api, post } from "./api";
import { formatNumber } from "./i18n/format";
import { SkillReader, type SkillRef } from "./SkillReader";
import { SkillsBrowse } from "./SkillsBrowse";

interface Skill {
  id: string;
  name: string;
  description: string;
  license: string;
  enabled: boolean;
  source: string;
  byChat?: boolean;
  files: number;
  bytes: number;
  scripts: boolean;
}
interface View {
  skills: Skill[];
  sources: string[];
  defaultSource: string;
}
interface Offered {
  source: string;
  path: string;
  id: string;
  name: string;
  description: string;
  license: string;
  files: number;
  bytes: number;
  scripts: boolean;
  installed: boolean;
}

const size = (bytes: number) =>
  bytes >= 1e6
    ? formatNumber(bytes / 1e6, { style: "unit", unit: "megabyte", maximumFractionDigits: 1, minimumFractionDigits: 1 })
    : formatNumber(Math.max(1, Math.round(bytes / 1000)), { style: "unit", unit: "kilobyte" });

export function SkillsTab({ onChanged }: { brand: string; onChanged: () => void }) {
  const { t } = useTranslation("settings");
  const [view, setView] = useState<View | null>(null);
  const [tab, setTab] = useState<"have" | "browse" | "get">("have");
  const [source, setSource] = useState("");
  const [offered, setOffered] = useState<Offered[] | "loading" | null>(null);
  /** The skill being got (its path in the repository). */
  const [getting, setGetting] = useState("");
  const [adding, setAdding] = useState("");
  const [note, setNote] = useState("");
  /** The skill open to read (null: none). */
  const [reading, setReading] = useState<SkillRef | null>(null);
  const took = useCallback(
    (v: View) => {
      setView(v);
      onChanged();
    },
    [onChanged],
  );

  useEffect(() => {
    api<View>("/api/skills")
      .then((v) => {
        setView(v);
        setSource(v.defaultSource);
        if (!v.skills.length) setTab("browse");
      })
      .catch((e) => setNote((e as Error).message));
  }, []);
  const look = useCallback((from: string, fresh = false) => {
    setOffered("loading");
    setNote("");
    api<{ skills: Offered[] }>(`/api/skills/catalog?source=${encodeURIComponent(from)}${fresh ? "&fresh=1" : ""}`)
      .then((d) => setOffered(d.skills))
      .catch((e) => {
        setOffered(null);
        setNote((e as Error).message);
      });
  }, []);
  useEffect(() => {
    if (tab === "get" && source) look(source);
  }, [tab, source, look]);

  if (!view) return <p className="muted">{note || t("skills.loading")}</p>;
  const act = async (work: () => Promise<View>) => {
    setNote("");
    try {
      took(await work());
      return true;
    } catch (e) {
      setNote((e as Error).message);
      return false;
    }
  };
  const install = async (s: Offered) => {
    setGetting(s.path || s.id);
    if (await act(() => post<View>("/api/skills/install", { source: s.source, path: s.path })))
      setOffered((list) =>
        Array.isArray(list) ? list.map((x) => (x.path === s.path ? { ...x, installed: true } : x)) : list,
      );
    setGetting("");
  };
  const addSource = async () => {
    const typed = adding.trim();
    if (!typed) return;
    setNote(t("skills.checking", { source: typed }));
    try {
      const v = await post<View>("/api/skills/sources", { add: typed });
      took(v);
      setAdding("");
      setNote("");
      // (The one just added is the last in the list.)
      setSource(v.sources[v.sources.length - 1]);
    } catch (e) {
      setNote((e as Error).message);
    }
  };

  return (
    <>
      <p className="lead">{t("skills.lead")}</p>
      <div className="tabs">
        <button className={tab === "have" ? "on" : ""} onClick={() => setTab("have")}>
          {t("skills.tabs.have")} <b className="tab-n">{view.skills.length}</b>
        </button>
        <button className={tab === "browse" ? "on" : ""} onClick={() => setTab("browse")}>
          {t("skills.tabs.browse")}
        </button>
        <button className={tab === "get" ? "on" : ""} onClick={() => setTab("get")}>
          {t("skills.tabs.repo")}
        </button>
      </div>

      {tab === "have" && (
        <div className="box">
          <div className="rows">
            {view.skills.map((s) => (
              <div className="src" key={s.id}>
                <b>
                  <button
                    className="skill-name"
                    title={t("skills.readTip", { name: s.name })}
                    onClick={() => setReading({ name: s.name, id: s.id })}
                  >
                    {s.name}
                  </button>
                  {s.scripts && (
                    <span
                      className="chip warn"
                      title={t("skills.scriptsTip")}
                      style={{ marginLeft: 8, fontWeight: 500 }}
                    >
                      {t("skills.scripts")}
                    </span>
                  )}
                </b>
                <span className="row end">
                  <label
                    className="check muted"
                    title={s.enabled ? t("onTip", { name: s.name }) : t("offTip", { name: s.name })}
                  >
                    <input
                      type="checkbox"
                      checked={s.enabled}
                      onChange={(e) => act(() => post<View>("/api/skills/enable", { id: s.id, on: e.target.checked }))}
                    />{" "}
                    {t("on")}
                  </label>
                  <button
                    className="icon-btn"
                    title={t("deleteNameTip", { name: s.name })}
                    onClick={async () => {
                      if (
                        await askConfirm({
                          ask: t("skills.deleteConfirm", { name: s.name }),
                          ok: t("common:actions.delete"),
                          danger: true,
                        })
                      )
                        act(() => post<View>("/api/skills/remove", { id: s.id }));
                    }}
                  >
                    <Trash2 />
                  </button>
                </span>
                <small title={s.description}>{s.description || t("skills.noDescription")}</small>
                <small>
                  {[
                    s.source
                      ? t("skills.from", { source: s.source })
                      : s.byChat
                        ? t("skills.byChat")
                        : t("skills.byHand"),
                    t("skills.files", { count: s.files }),
                    size(s.bytes),
                  ].join(" · ")}
                </small>
              </div>
            ))}
            {!view.skills.length && (
              <div className="src">
                <span className="muted">{t("noneYet")}</span>
                <button className="btn small" onClick={() => setTab("browse")}>
                  <Download /> {t("skills.browse")}
                </button>
              </div>
            )}
          </div>
          {view.skills.length > 0 && <span className="muted small">{t("skills.cost")}</span>}
        </div>
      )}

      {reading && <SkillReader skill={reading} onClose={() => setReading(null)} />}
      {tab === "browse" && (
        <SkillsBrowse
          onRead={setReading}
          onInstalled={() =>
            api<View>("/api/skills")
              .then(took)
              .catch(() => {})
          }
        />
      )}

      {tab === "get" && (
        <>
          <div className="box">
            <div className="row">
              <span className="muted small">{t("skills.repo.from")}</span>
              <div className="seg">
                {view.sources.map((s) => (
                  <button key={s} className={source === s ? "on" : ""} onClick={() => setSource(s)}>
                    {s}
                  </button>
                ))}
              </div>
              <a
                className="link-btn"
                href={`https://github.com/${source}`}
                target="_blank"
                rel="noreferrer"
                title={t("skills.repo.openTip")}
              >
                GitHub <ExternalLink />
              </a>
              <span className="fill" />
              {source !== view.defaultSource && (
                <button
                  className="icon-btn"
                  title={t("skills.repo.removeTip", { source })}
                  onClick={() =>
                    act(() => post<View>("/api/skills/sources", { remove: source })).then(() =>
                      setSource(view.defaultSource),
                    )
                  }
                >
                  <X />
                </button>
              )}
              <button
                className="icon-btn"
                title={t("common:actions.refresh")}
                disabled={offered === "loading"}
                onClick={() => look(source, true)}
              >
                <RefreshCw className={offered === "loading" ? "spin" : ""} />
              </button>
            </div>
            <div className="rows">
              {offered === "loading" && (
                <div className="src">
                  <span className="muted">
                    <LoaderCircle className="spin" /> {t("skills.repo.loading", { source })}
                  </span>
                </div>
              )}
              {Array.isArray(offered) &&
                offered.map((s) => (
                  <div className="src" key={s.path || s.id}>
                    <b>
                      <button
                        className="skill-name"
                        title={t("skills.readTip", { name: s.name })}
                        onClick={() => setReading({ name: s.name, source: s.source, path: s.path })}
                      >
                        {s.name}
                      </button>
                      {s.scripts && (
                        <span
                          className="chip warn"
                          title={t("skills.scriptsTip")}
                          style={{ marginLeft: 8, fontWeight: 500 }}
                        >
                          {t("skills.scripts")}
                        </span>
                      )}
                    </b>
                    {s.installed ? (
                      <span className="state up">{t("installed")}</span>
                    ) : (
                      <button className="btn small" disabled={!!getting} onClick={() => install(s)}>
                        {getting === (s.path || s.id) ? (
                          <>
                            <LoaderCircle className="spin" /> {t("installing")}
                          </>
                        ) : (
                          <>
                            <Download /> {t("common:actions.install")}
                          </>
                        )}
                      </button>
                    )}
                    <small title={s.description}>{s.description || t("skills.noDescription")}</small>
                    <small>
                      {[
                        t("skills.files", { count: s.files }),
                        size(s.bytes),
                        /license/i.test(s.license) && s.license.length > 20 ? t("skills.licence") : s.license,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </div>
                ))}
              {Array.isArray(offered) && !offered.length && (
                <div className="src">
                  <span className="muted">{t("skills.repo.empty")}</span>
                </div>
              )}
            </div>
          </div>

          <h2>{t("skills.repo.addTitle")}</h2>
          <div className="box">
            <span className="muted">{t("skills.repo.addAbout")}</span>
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                addSource();
              }}
            >
              <input
                style={{ flex: 1, minWidth: 220 }}
                value={adding}
                onChange={(e) => setAdding(e.target.value)}
                placeholder={t("skills.repo.addPlaceholder")}
                spellCheck={false}
              />
              <button className="btn" disabled={!adding.trim()}>
                <Plus /> {t("common:actions.add")}
              </button>
            </form>
            <span className="muted small">
              <Trans t={t} i18nKey="skills.repo.own" components={{ code: <code /> }} />
            </span>
          </div>
        </>
      )}
      {note && (
        <p className="warn" style={{ marginTop: 12 }}>
          <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {note}
        </p>
      )}
    </>
  );
}
