// Settings → Apps: the apps the chat can use. One is added by the address it runs at: it's asked who it is and what
// it would like from the portal (its manifest, shared/protocol.ts), and the person decides what it gets. An app runs
// on its own; the portal only talks to it.
import { askConfirm } from "./Ask";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  Play,
  Plus,
  RotateCw,
  Search,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import type { Manifest } from "../shared/protocol";
import type { AppEntry, AppInfo, SettingsView } from "../shared/types";
import { Trans, useTranslation } from "react-i18next";
import { api, post, put } from "./api";
import { AppIcon } from "./icons";

const WANTS: Record<"models" | "gmail" | "drive" | "cloud", { label: string; what: string }> = {
  cloud: { label: "apps.wants.cloud", what: "apps.wants.cloudHint" },
  drive: { label: "apps.wants.drive", what: "apps.wants.driveHint" },
  models: { label: "apps.wants.models", what: "apps.wants.modelsHint" },
  gmail: { label: "apps.wants.gmail", what: "apps.wants.gmailHint" },
};
/** Why an app isn't there, as the server says it (server/apps), as keys; any other is shown as it comes. */
const PROBLEMS: Record<string, string> = Object.fromEntries(
  (
    [
      ["apps.problem.off", "switched off"],
      ["apps.problem.notRunning", "not running at this address"],
      [
        "apps.problem.protocol",
        "running, but it doesn't speak the app protocol (an older version? update or restart it)",
      ],
      ["apps.problem.noGmail", "no Gmail account connected (Settings → Accounts)"],
      ["apps.problem.noSearch", "web search isn't set up (Settings → Web search)"],
    ] as const
  ).map(([key, said]) => [said, key]),
);
interface Check {
  url: string;
  manifest: Manifest | null;
  problem: string;
  local: boolean;
}
interface Props {
  brand: string;
  apps: AppInfo[];
  entries: AppEntry[];
  onSaved: (s: SettingsView) => void;
  /** An app came back from a restart: its page, if open, is loaded afresh. */ onRestarted: (id: string) => void;
}

/** An app the portal knows where to get (server/apps/catalog.ts). */
interface Known {
  id: string;
  name: string;
  description: string;
  icon: string;
  repo: string;
  url: string;
  dir: string;
  installed: boolean;
  added: boolean;
  job: { action: "install" | "update"; step: string; log: string[]; done: boolean; error?: string } | null;
}

/** The apps that can be installed from their GitHub page: downloaded, built, added to the list and started. */
function Catalog({ onChanged }: { brand: string; onChanged: () => void }) {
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

/** How an app is started when it isn't running: a command and its folder, and whether that happens with the portal.
 *  An app that says how it was started (its manifest) has that filled in, to be saved. */
function StartFold({
  brand,
  app,
  entry,
  onSave,
}: {
  brand: string;
  app: AppInfo;
  entry: AppEntry;
  onSave: (start: AppEntry["start"]) => void;
}) {
  const { t } = useTranslation("settings");
  const [d, setD] = useState(
    entry.start || { cwd: app.launch?.cwd || "", command: app.launch?.command || "", auto: true },
  );
  const changed = entry.start
    ? d.cwd !== entry.start.cwd || d.command !== entry.start.command || d.auto !== entry.start.auto
    : !!d.command.trim();
  return (
    <>
      {!entry.start && app.launch && (
        <div className="row">
          <button className="btn small" onClick={() => onSave({ ...app.launch!, auto: true })}>
            <Play /> {t("apps.start.auto")}
          </button>
          <span className="muted" style={{ fontSize: ".88em" }}>
            {t("apps.start.autoHint", { app: app.name, brand })}
          </span>
        </div>
      )}
      <details className="fold">
        <summary>
          {entry.start
            ? entry.start.auto
              ? t("apps.start.withBrand", { brand })
              : t("apps.start.withButton")
            : t("apps.start.command")}
        </summary>
        <span className="muted" style={{ fontSize: ".88em" }}>
          <Trans t={t} i18nKey="apps.start.about" values={{ app: app.name }} components={{ code: <code /> }} />
        </span>
        <label className="field">
          {t("apps.start.commandLabel")}
          <input
            value={d.command}
            onChange={(e) => setD({ ...d, command: e.target.value })}
            placeholder="node server.mjs"
            spellCheck={false}
          />
        </label>
        <label className="field">
          {t("apps.start.folder")}
          <input
            value={d.cwd}
            onChange={(e) => setD({ ...d, cwd: e.target.value })}
            placeholder={t("apps.start.folderPlaceholder")}
            spellCheck={false}
          />
        </label>
        <label className="check">
          <input type="checkbox" checked={d.auto} onChange={(e) => setD({ ...d, auto: e.target.checked })} />{" "}
          {t("apps.start.withStart", { brand })}
        </label>
        <div className="row">
          <button
            className="btn small"
            disabled={!changed || !d.command.trim()}
            onClick={() => onSave({ cwd: d.cwd.trim(), command: d.command.trim(), auto: d.auto })}
          >
            {t("common:actions.save")}
          </button>
          {entry.start && (
            <button className="link-btn" onClick={() => onSave(undefined)}>
              {t("apps.start.remove")}
            </button>
          )}
        </div>
      </details>
    </>
  );
}

export function AppsTab({ brand, apps, entries, onSaved, onRestarted }: Props) {
  const { t } = useTranslation("settings");
  /** Apps found running on this computer that aren't in the list (null: not looked yet). */
  const [around, setAround] = useState<{ url: string; manifest: Manifest }[] | null>(null);
  const [looking, setLooking] = useState(false);
  /** Adding an app that says how it was started: whether the portal should start it from now on. */
  const [startToo, setStartToo] = useState(true);
  const [tab, setTab] = useState<"have" | "add">("have");
  /** The apps whose details are open (by address): closed, an app is one line. */
  const [open, setOpen] = useState<string[]>([]);
  /** After an install: the settings (the app was added to the list) are read again. */
  const refresh = useCallback(() => {
    api<SettingsView>("/api/settings")
      .then(onSaved)
      .catch(() => {});
  }, [onSaved]);
  const look = async () => {
    setLooking(true);
    setNote("");
    try {
      setAround(await api<{ url: string; manifest: Manifest }[]>("/api/apps/find"));
    } catch (e) {
      setNote((e as Error).message);
    }
    setLooking(false);
  };
  const start = async (a: AppInfo) => {
    setRestarting(a.url);
    setNote(t("apps.note.starting", { name: a.name }));
    try {
      const r = await post<{ version: string }>("/api/apps/start", { url: a.url });
      setNote(
        r.version
          ? t("apps.note.runningVersion", { name: a.name, version: r.version })
          : t("apps.note.running", { name: a.name }),
      );
      onRestarted(a.id);
    } catch (e) {
      setNote((e as Error).message);
    }
    setRestarting("");
  };
  const [address, setAddress] = useState("");
  const [found, setFound] = useState<Check | null>(null);
  const [give, setGive] = useState({ models: false, gmail: false, drive: false, cloud: false });
  const [note, setNote] = useState("");
  const save = async (next: AppEntry[], done = "") => {
    setNote("");
    try {
      onSaved(await put<SettingsView>("/api/settings", { apps: next }));
      setNote(done);
    } catch (e) {
      setNote((e as Error).message);
    }
  };
  /** The app being restarted (its address). */
  const [restarting, setRestarting] = useState("");
  const restart = async (a: AppInfo) => {
    setRestarting(a.url);
    setNote(t("apps.note.restarting", { name: a.name }));
    try {
      const r = await post<{ rebuilt: boolean; version: string }>("/api/apps/restart", { url: a.url });
      setNote(
        r.rebuilt
          ? r.version
            ? t("apps.note.rebuiltVersion", { name: a.name, version: r.version })
            : t("apps.note.rebuilt", { name: a.name })
          : r.version
            ? t("apps.note.restartedVersion", { name: a.name, version: r.version })
            : t("apps.note.restarted", { name: a.name }),
      );
      onRestarted(a.id);
    } catch (e) {
      setNote((e as Error).message);
    }
    setRestarting("");
  };
  const change = (url: string, patch: Partial<AppEntry>) =>
    save(entries.map((e) => (e.url === url ? { ...e, ...patch } : e)));
  const check = async () => {
    setNote("");
    setFound(null);
    try {
      setFound(await post<Check>("/api/apps/check", { url: address }));
      setGive({ models: false, gmail: false, drive: false, cloud: false });
    } catch (e) {
      setNote((e as Error).message);
    }
  };
  const add = () => {
    if (!found?.manifest) return;
    const launch = found.local && startToo ? found.manifest.launch : undefined;
    save(
      [
        ...entries.filter((e) => e.url !== found.url),
        { url: found.url, enabled: true, grants: give, ...(launch ? { start: { ...launch, auto: true } } : {}) },
      ],
      t("apps.note.added", { name: found.manifest.name }),
    );
    setFound(null);
    setAddress("");
    setAround((list) => list && list.filter((x) => x.url !== found.url));
    setTab("have");
  };

  return (
    <>
      <div className="tabs">
        <button className={tab === "have" ? "on" : ""} onClick={() => setTab("have")}>
          {t("apps.tabs.have")} <b className="tab-n">{apps.length}</b>
        </button>
        <button className={tab === "add" ? "on" : ""} onClick={() => setTab("add")}>
          {t("apps.tabs.add")}
        </button>
      </div>
      {tab === "have" &&
        apps.map((a) => {
          const entry = entries.find((e) => e.url === a.url),
            shown = a.tools.filter((t) => !t.hidden),
            key = a.url || a.id,
            isOpen = open.includes(key);
          const granted = entry ? (a.wants || []).filter((w) => entry.grants[w]).length : 0;
          return (
            <div className={`box app-card${isOpen ? " open" : ""}`} key={key}>
              <div className="box-head">
                <button
                  className="app-fold"
                  title={isOpen ? t("apps.hideDetails") : t("apps.showDetails")}
                  onClick={() => setOpen((all) => (isOpen ? all.filter((x) => x !== key) : [...all, key]))}
                >
                  {isOpen ? <ChevronDown /> : <ChevronRight />}
                  <AppIcon name={a.icon} /> <b>{a.name}</b>
                </button>
                <span className={`state ${a.running ? "up" : a.enabled ? "down" : ""}`}>
                  {a.running
                    ? a.version
                      ? t("ollama.runningVersion", { version: a.version })
                      : t("strata.state.running")
                    : PROBLEMS[a.problem]
                      ? t(PROBLEMS[a.problem])
                      : a.problem}
                </span>
                <span className="fill" />
                {a.builtIn ? (
                  <span className="chip">{t("apps.builtIn")}</span>
                ) : (
                  <>
                    {!a.running && a.enabled && entry?.start && (
                      <button
                        className="icon-btn"
                        disabled={!!restarting}
                        title={t("apps.startTip", { name: a.name })}
                        onClick={() => start(a)}
                      >
                        {restarting === a.url ? <RotateCw className="spin" /> : <Play />}
                      </button>
                    )}
                    {a.restart && a.running && (
                      <button
                        className="icon-btn"
                        disabled={!!restarting}
                        title={t("apps.restartTip", { name: a.name })}
                        onClick={() => restart(a)}
                      >
                        <RotateCw className={restarting === a.url ? "spin" : ""} />
                      </button>
                    )}
                    <label
                      className="check muted"
                      title={a.enabled ? t("onTip", { name: a.name }) : t("offTip", { name: a.name })}
                    >
                      <input
                        type="checkbox"
                        checked={a.enabled}
                        onChange={(e) => change(a.url, { enabled: e.target.checked })}
                      />{" "}
                      {t("on")}
                    </label>
                    <button
                      className="icon-btn"
                      title={t("removeNameTip", { name: a.name })}
                      onClick={async () => {
                        if (
                          await askConfirm({
                            ask: t("apps.removeConfirm", { name: a.name }),
                            ok: t("common:actions.remove"),
                            danger: true,
                          })
                        )
                          save(entries.filter((e) => e.url !== a.url));
                      }}
                    >
                      <Trash2 />
                    </button>
                  </>
                )}
              </div>
              {!isOpen && (
                <span className="muted small app-line">
                  {[
                    a.description,
                    shown.length ? t("apps.tools", { count: shown.length }) : "",
                    (a.wants || []).length ? t("apps.granted", { granted, count: (a.wants || []).length }) : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )}
              {isOpen && (
                <>
                  {a.description && <span>{a.description}</span>}
                  {!a.builtIn && (
                    <span className="muted" style={{ fontSize: ".86em" }}>
                      <Trans
                        t={t}
                        i18nKey={a.frameUrl ? "apps.runsAtPage" : "apps.runsAtTools"}
                        values={{ url: a.url }}
                        components={{ code: <code /> }}
                      />
                    </span>
                  )}
                  {entry && (a.wants || []).length > 0 && (
                    <div className="grants">
                      {(a.wants || []).map((w) => (
                        <label className="check" key={w}>
                          <input
                            type="checkbox"
                            checked={entry.grants[w]}
                            onChange={(e) => change(a.url, { grants: { ...entry.grants, [w]: e.target.checked } })}
                          />
                          <span>
                            {t(WANTS[w].label)} <span className="muted">{t(WANTS[w].what)}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                  {entry && !a.builtIn && /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(a.url) && (
                    <StartFold
                      key={entry.start ? "set" : a.launch?.command || "none"}
                      brand={brand}
                      app={a}
                      entry={entry}
                      onSave={(s) => {
                        const { start: _was, ...rest } = entry;
                        save(
                          entries.map((e) => (e.url === a.url ? (s ? { ...rest, start: s } : rest) : e)),
                          s ? t("common:actions.saved") : "",
                        );
                      }}
                    />
                  )}
                  {shown.length > 0 && (
                    <details className="fold">
                      <summary>{t("apps.toolsForChat", { count: shown.length })}</summary>
                      <ul className="tool-list">
                        {shown.map((t) => (
                          <li key={t.name}>
                            <code>{t.name}</code>
                            <span>{t.description}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </>
              )}
            </div>
          );
        })}

      {tab === "add" && (
        <>
          <h2>{t("apps.add.title")}</h2>
          <div className="box">
            <p className="lead">{t("apps.add.lead")}</p>
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                check();
              }}
            >
              <input
                style={{ flex: 1, minWidth: 220 }}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="http://127.0.0.1:4100"
                spellCheck={false}
              />
              <button className="btn" disabled={!address.trim()}>
                {t("apps.add.check")}
              </button>
            </form>
            <div className="row">
              <button className="btn small" disabled={looking} onClick={look}>
                <Search /> {looking ? t("searching") : t("apps.add.find")}
              </button>
              {around && !around.length && (
                <span className="muted" style={{ fontSize: ".88em" }}>
                  {t("apps.add.none")}
                </span>
              )}
            </div>
            {around && around.length > 0 && (
              <div className="rows">
                {around.map((x) => (
                  <div className="src" key={x.url}>
                    <b>
                      <AppIcon name={x.manifest.icon} /> {x.manifest.name}
                    </b>
                    <button
                      className="btn small"
                      onClick={() => {
                        setFound({ url: x.url, manifest: x.manifest, problem: "", local: true });
                        setGive({ models: false, gmail: false, drive: false, cloud: false });
                        setStartToo(true);
                      }}
                    >
                      <Plus /> {t("common:actions.add")}
                    </button>
                    <small>
                      {x.url}
                      {x.manifest.version ? ` · ${x.manifest.version}` : ""} · {x.manifest.description}
                    </small>
                  </div>
                ))}
              </div>
            )}
            {found && !found.manifest && (
              <span className="warn">
                <TriangleAlert style={{ verticalAlign: "-0.15em" }} />{" "}
                {t("apps.add.nothing", {
                  url: found.url,
                  problem: PROBLEMS[found.problem] ? t(PROBLEMS[found.problem]) : found.problem,
                })}
              </span>
            )}
            {found?.manifest && (
              <div className="box inset">
                <div className="box-head">
                  <b>
                    <AppIcon name={found.manifest.icon} /> {found.manifest.name}
                  </b>
                  {found.manifest.version && <span className="muted">{found.manifest.version}</span>}
                </div>
                <span>{found.manifest.description}</span>
                <span className="muted" style={{ fontSize: ".9em" }}>
                  {t(found.manifest.page ? "apps.add.toolsPage" : "apps.add.tools", {
                    count: (found.manifest.tools || []).filter((x) => !x.hidden).length,
                  })}
                </span>
                {!found.local && (
                  <span className="warn">
                    <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {t("apps.add.remote")}
                  </span>
                )}
                {(found.manifest.wants || []).length > 0 && (
                  <>
                    <span className="sub">{t("apps.add.wants")}</span>
                    <div className="grants">
                      {(found.manifest.wants || []).map((w) => (
                        <label className="check" key={w}>
                          <input
                            type="checkbox"
                            checked={give[w]}
                            onChange={(e) => setGive({ ...give, [w]: e.target.checked })}
                          />
                          <span>
                            {t(WANTS[w].label)} <span className="muted">{t(WANTS[w].what)}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                    <span className="muted" style={{ fontSize: ".88em" }}>
                      {t("apps.add.trust")}
                    </span>
                  </>
                )}
                {found.local && found.manifest.launch && (
                  <label className="check">
                    <input type="checkbox" checked={startToo} onChange={(e) => setStartToo(e.target.checked)} />
                    <span>
                      {t("apps.start.withStart", { brand })}{" "}
                      <span className="muted">
                        <Trans
                          t={t}
                          i18nKey="apps.add.startHint"
                          values={{ command: found.manifest.launch.command }}
                          components={{ code: <code /> }}
                        />
                      </span>
                    </span>
                  </label>
                )}
                <div className="row">
                  <button className="btn primary small" onClick={add}>
                    <Plus /> {t("apps.add.addName", { name: found.manifest.name })}
                  </button>
                  <button className="btn small" onClick={() => setFound(null)}>
                    {t("common:actions.cancel")}
                  </button>
                </div>
              </div>
            )}
            <span className="muted" style={{ fontSize: ".88em" }}>
              <Trans t={t} i18nKey="apps.add.own" components={{ code: <code /> }} />
            </span>
          </div>
          <Catalog brand={brand} onChanged={refresh} />
        </>
      )}
      {note && (
        <p className="muted" style={{ marginTop: 12 }}>
          {note}
        </p>
      )}
    </>
  );
}
