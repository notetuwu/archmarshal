// Settings → Local models → Ollama: Ollama on this computer. Whether it's installed and running (and installing it,
// where that can be done from here), the graphics card, the models installed, models from ollama.com that fit this
// card, a search of its library, and downloads with their progress. The trip planner's local-model manager, moved here.
import { askConfirm } from "./Ask";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Cpu, Download, ExternalLink, Play, Search, Trash2, X } from "lucide-react";
import i18n from "i18next";
import { Trans, useTranslation } from "react-i18next";
import { api, post } from "./api";
import { formatNumber } from "./i18n/format";
import { ProgramUpdate } from "./ProgramUpdate";

interface Pull {
  name: string;
  status: string;
  total: number;
  completed: number;
  error?: string;
  done: boolean;
}
interface Install {
  phase: "idle" | "running" | "done" | "error";
  log: string[];
  error: string;
  command: string;
  canRun: boolean;
}
interface Info {
  installed: boolean;
  running: boolean;
  version: string;
  gpu: { name: string; memGb: number; unified?: boolean } | null;
  url: string;
  models: { name: string; size: number; params: string; quant: string; loaded: boolean }[];
  pulls: Pull[];
  install: Install;
  /** Its address is another computer's: nothing here starts or installs it. */ remote?: boolean;
}
interface Rec {
  model: string;
  tag: string;
  sizeGb: number;
  context: string;
  caps: string[];
  description: string;
}
interface Lib {
  name: string;
  description: string;
  caps: string[];
  sizes: string[];
  downloads: number;
  cloudOnly: boolean;
}
interface Tag {
  name: string;
  sizeGb: number;
  context: string;
}

const gb = (bytes: number) =>
  i18n.t("settings:strata.gb", {
    size: formatNumber(bytes / 1024 ** 3, {
      minimumFractionDigits: bytes > 10 * 1024 ** 3 ? 0 : 1,
      maximumFractionDigits: bytes > 10 * 1024 ** 3 ? 0 : 1,
    }),
  });

/** `children`: the settings that belong to Ollama itself (starting by itself, its address), shown under its status. */
export function OllamaPanel({ onChanged, children }: { onChanged: () => void; children?: ReactNode }) {
  const { t } = useTranslation("settings");
  const [tab, setTab] = useState<"have" | "fit" | "find">("have");
  const [info, setInfo] = useState<Info | null>(null);
  const [recs, setRecs] = useState<Rec[] | null>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Lib[] | null>(null);
  const [tags, setTags] = useState<Record<string, Tag[] | "loading">>({});
  const [note, setNote] = useState("");
  const load = useCallback(
    () =>
      api<Info>("/api/ollama")
        .then(setInfo)
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    load();
    api<{ models: Rec[] }>("/api/ollama/recommend")
      .then((r) => setRecs(r.models))
      .catch(() => setRecs([]));
  }, [load]);

  const updated = useCallback(() => {
    load();
    onChanged();
  }, [load, onChanged]);
  // While something downloads or Ollama installs: look every second; when it's done, the model list is read again.
  const busy = !!info && (info.pulls.some((p) => !p.done) || info.install.phase === "running");
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(load, 1000);
    return () => {
      clearInterval(timer);
      onChanged();
    };
  }, [busy, load, onChanged]);

  if (!info) return <p className="muted">{t("ollama.loading")}</p>;
  const have = new Set(info.models.map((m) => m.name));
  const pullOf = (name: string) => info.pulls.find((p) => p.name === name);
  const act = async (work: () => Promise<unknown>) => {
    setNote("");
    try {
      await work();
      await load();
      onChanged();
    } catch (e) {
      setNote((e as Error).message);
    }
  };
  const pull = (name: string) => act(() => post("/api/ollama/pull", { name }));
  const fits = (sizeGb: number) =>
    !info.gpu || sizeGb + Math.max(2.5, sizeGb * 0.15) <= (info.gpu.unified ? info.gpu.memGb * 0.65 : info.gpu.memGb);

  /** Install, or its progress, or that it's there. */
  const Get = ({ name }: { name: string }) => {
    const p = pullOf(name);
    if (p && !p.done)
      return (
        <span className="pull">
          <i>
            <em style={{ width: `${p.total ? (p.completed / p.total) * 100 : 3}%` }} />
          </i>
          <small>
            {p.status}
            {p.total ? ` ${formatNumber(p.completed / p.total, { style: "percent", maximumFractionDigits: 0 })}` : ""}
          </small>
          <button
            className="icon-btn"
            title={t("strata.cancelTip")}
            onClick={() => act(() => post("/api/ollama/cancel", { name }))}
          >
            <X />
          </button>
        </span>
      );
    if (have.has(name)) return <span className="state up">{t("installed")}</span>;
    return (
      <span className="row" style={{ flexWrap: "nowrap" }}>
        {p?.error && <small className="warn">{p.error}</small>}
        <button className="btn small" disabled={!info.running} onClick={() => pull(name)}>
          <Download /> {t("common:actions.install")}
        </button>
      </span>
    );
  };

  return (
    <>
      <div className="box">
        <div className="src">
          <b>Ollama</b>
          <span className="row" style={{ gridRow: "1 / span 2", gridColumn: 2, flexWrap: "nowrap" }}>
            <span className={`state ${info.running ? "up" : info.installed ? "down" : ""}`}>
              {info.running
                ? info.version
                  ? t("ollama.runningVersion", { version: info.version })
                  : t("strata.state.running")
                : info.remote
                  ? t("status.notAnswering")
                  : info.installed
                    ? t("status.notRunning")
                    : t("strata.state.notInstalled")}
            </span>
            {info.installed && !info.running && !info.remote && (
              <button className="btn small" onClick={() => act(() => post("/api/ollama/start", {}))}>
                <Play /> {t("ollama.start")}
              </button>
            )}
          </span>
          <small>
            {info.remote ? (
              t("ollama.remote", { url: info.url })
            ) : info.gpu ? (
              <>
                <Cpu style={{ verticalAlign: "-0.15em" }} /> {info.gpu.name} ·{" "}
                {t("strata.gb", { size: formatNumber(info.gpu.memGb) })}
              </>
            ) : (
              t("ollama.noGpu")
            )}
          </small>
        </div>
        {info.installed && !info.remote && <ProgramUpdate api="/api/ollama" name="Ollama" onDone={updated} />}
        {!info.installed && !info.remote && (
          <div className="box inset">
            <b>{t("ollama.install")}</b>
            <span className="muted">{t("ollama.installAbout")}</span>
            {info.install.canRun ? (
              <div className="row">
                <button
                  className="btn primary small"
                  disabled={info.install.phase === "running"}
                  onClick={() => act(() => post("/api/ollama/install", {}))}
                >
                  <Download /> {info.install.phase === "running" ? t("installing") : t("ollama.install")}
                </button>
                <span className="muted" style={{ fontSize: ".88em" }}>
                  <Trans
                    t={t}
                    i18nKey="strata.install.runs"
                    values={{ command: info.install.command }}
                    components={{ code: <code /> }}
                  />
                </span>
              </div>
            ) : (
              <span>
                <Trans
                  t={t}
                  i18nKey="strata.install.manual"
                  values={{ command: info.install.command }}
                  components={{ code: <code /> }}
                />
              </span>
            )}
            {info.install.phase === "running" && (
              <pre className="log">{info.install.log.slice(-6).join("\n") || t("starting")}</pre>
            )}
            {info.install.phase === "error" && (
              <span className="warn">
                {info.install.error}{" "}
                <a href="https://ollama.com/download" target="_blank" rel="noreferrer">
                  ollama.com/download <ExternalLink />
                </a>
              </span>
            )}
          </div>
        )}

        {children}
      </div>

      {info.running && (
        <>
          <div className="tabs">
            <button className={tab === "have" ? "on" : ""} onClick={() => setTab("have")}>
              {t("installed")} <b className="tab-n">{info.models.length}</b>
            </button>
            {recs !== null && recs.length > 0 && !info.remote && (
              <button className={tab === "fit" ? "on" : ""} onClick={() => setTab("fit")}>
                {t("ollama.fitTab")}
              </button>
            )}
            <button className={tab === "find" ? "on" : ""} onClick={() => setTab("find")}>
              {t("strata.findTab")}
            </button>
          </div>
          {tab === "have" && (
            <div className="box">
              <div className="rows">
                {info.models.map((m) => (
                  <div className="src" key={m.name}>
                    <b>{m.name}</b>
                    <span className="row" style={{ gridRow: "1 / span 2", gridColumn: 2, flexWrap: "nowrap" }}>
                      {m.loaded && <span className="state up">{t("ollama.loaded")}</span>}
                      <button
                        className="icon-btn"
                        title={t("strata.deleteTip", { model: m.name })}
                        onClick={async () => {
                          if (
                            await askConfirm({
                              ask: t("ollama.deleteConfirm", { model: m.name, size: gb(m.size) }),
                              ok: t("common:actions.delete"),
                              danger: true,
                            })
                          )
                            act(() =>
                              api("/api/ollama/model", { method: "DELETE", body: JSON.stringify({ name: m.name }) }),
                            );
                        }}
                      >
                        <Trash2 />
                      </button>
                    </span>
                    <small>{[gb(m.size), m.params, m.quant].filter(Boolean).join(" · ")}</small>
                  </div>
                ))}
                {!info.models.length && (
                  <div className="src">
                    <span className="muted">{t("noneYet")}</span>
                    <button className="btn small" onClick={() => setTab(recs?.length ? "fit" : "find")}>
                      {t("strata.findTab")}
                    </button>
                  </div>
                )}
                {info.pulls
                  .filter((p) => !have.has(p.name) && !p.done)
                  .map((p) => (
                    <div className="src" key={p.name}>
                      <b>{p.name}</b>
                      <Get name={p.name} />
                      <small>{t("ollama.downloading")}</small>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {info.remote && <span className="muted small">{t("ollama.remotePull")}</span>}
          {tab === "fit" && recs !== null && recs.length > 0 && !info.remote && (
            <div className="box">
              <div className="rows">
                {recs.map((r) => (
                  <div className="src" key={r.tag}>
                    <b>{r.tag}</b>
                    <Get name={r.tag} />
                    <small>
                      {[
                        t("strata.gb", { size: formatNumber(r.sizeGb) }),
                        r.context && t("ollama.context", { size: r.context }),
                        r.caps.join(", "),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                    <small>{r.description}</small>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "find" && (
            <div className="box">
              <form
                className="search-box"
                onSubmit={(e) => {
                  e.preventDefault();
                  setFound(null);
                  setNote("");
                  api<Lib[]>(`/api/ollama/library?q=${encodeURIComponent(q)}`)
                    .then(setFound)
                    .catch((err) => {
                      setFound([]);
                      setNote((err as Error).message);
                    });
                }}
              >
                <Search />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("ollama.findPlaceholder")} />
              </form>
              {/^[\w.\-/]+:[\w.\-]+$/.test(q.trim()) && (
                <div className="src">
                  <b>{q.trim()}</b>
                  <Get name={q.trim()} />
                  <small>{t("ollama.exactName")}</small>
                </div>
              )}
              {found && (
                <div className="rows">
                  {found
                    .filter((m) => !m.cloudOnly)
                    .slice(0, 12)
                    .map((m) => {
                      const tg = tags[m.name];
                      return (
                        <div className="lib" key={m.name}>
                          <div className="src">
                            <b>{m.name}</b>
                            <button
                              className="link-btn"
                              style={{ gridRow: "1 / span 2", gridColumn: 2 }}
                              onClick={() => {
                                if (tg) return setTags(({ [m.name]: _gone, ...rest }) => rest);
                                setTags((x) => ({ ...x, [m.name]: "loading" }));
                                api<Tag[]>(`/api/ollama/tags?model=${encodeURIComponent(m.name)}`)
                                  .then((list) => setTags((x) => ({ ...x, [m.name]: list })))
                                  .catch(() => setTags((x) => ({ ...x, [m.name]: [] })));
                              }}
                            >
                              {tg ? t("hideSizes") : t("sizes")}
                            </button>
                            <small>
                              {[
                                m.caps.join(", "),
                                m.sizes.join(" "),
                                t("ollama.downloads", {
                                  count: m.downloads,
                                  n: formatNumber(m.downloads, { notation: "compact", maximumFractionDigits: 1 }),
                                }),
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                            <small>{m.description}</small>
                          </div>
                          {tg === "loading" && <small className="muted">{t("ollama.loadingSizes")}</small>}
                          {Array.isArray(tg) &&
                            (tg.length ? (
                              tg
                                .filter((x) => !/:latest$/.test(x.name) && !x.name.split(":")[1].includes("-"))
                                .map((x) => (
                                  <div className="src size" key={x.name}>
                                    <span>{x.name}</span>
                                    <Get name={x.name} />
                                    <small className={fits(x.sizeGb) ? "" : "warn"}>
                                      {[
                                        t("strata.gb", { size: formatNumber(x.sizeGb) }),
                                        x.context ? t("ollama.context", { size: x.context }) : "",
                                        fits(x.sizeGb) ? "" : t("ollama.tooBig"),
                                      ]
                                        .filter(Boolean)
                                        .join(" · ")}
                                    </small>
                                  </div>
                                ))
                            ) : (
                              <small className="muted">{t("ollama.noSizes")}</small>
                            ))}
                        </div>
                      );
                    })}
                  {!found.length && !note && (
                    <div className="src">
                      <span className="muted">{t("ollama.nothingFound")}</span>
                    </div>
                  )}
                </div>
              )}
              {!found && <span className="muted small">{t("ollama.findHint")}</span>}
            </div>
          )}
        </>
      )}
      {note && <span className="warn">{note}</span>}
    </>
  );
}
