// Settings → Local models → Strata: Strata on this computer. Whether it's installed (and installing
// it, where that can be done from here), the model it serves, the models it has, getting one and running it. Strata
// serves one model at a time, so running one stops the one before. What it's doing (running, starting, downloading…)
// is the one look every view shares (useStrataNow, shared/strata.ts), so this page never says otherwise than the
// list of local models, the model menu or a chat's line.
import { askConfirm } from "./Ask";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Download, ExternalLink, Pause, Play, RotateCw, Search, Square, Trash2, X } from "lucide-react";
import i18n from "i18next";
import { Trans, useTranslation } from "react-i18next";
import { api, post } from "./api";
import { formatNumber, formatTime } from "./i18n/format";
import { strataLook, useStrataNow } from "./StrataStart";
import { downloadLine, gbs, pct, share, stateWords } from "./strataWords";
import { ProgramUpdate } from "./ProgramUpdate";
import type { StrataStatus } from "../shared/strata";

/** file, done, total, rate: the file downloading now, its bytes here and in all, and bytes a second. */
interface Job {
  family: string;
  model: string;
  phase: "running" | "paused" | "done" | "error";
  line: string;
  pct: number | null;
  file: string;
  done: number;
  total: number;
  rate: number;
  /** Which of the model's files this is, the bytes of all of them here, and the whole download (0: not known). */ nth?: number;
  allDone?: number;
  allTotal?: number;
  log: string[];
  error: string;
}
interface Install {
  phase: "idle" | "running" | "done" | "error";
  log: string[];
  error: string;
  command: string;
  canRun: boolean;
}
/** One model of Strata's catalog. fit: Strata's word for this computer (fits, tight, slower, disk). */
interface Model {
  family: string;
  familyTitle: string;
  model: string;
  id: string;
  about: string;
  sizeGb: number;
  fit: string;
  fitWords: string;
  installed: boolean;
  recommended: boolean;
  experimental: boolean;
}
interface Info {
  installed: boolean;
  version: string;
  running: boolean;
  serving: string[];
  url: string;
  managed: boolean;
  gpu: { name: string; memGb: number } | null;
  /** The context the running model was started with (0: none running), and the one the settings ask for. */
  context: number;
  wanted: number;
  models: { id: string; problem: string; family: string; model: string }[];
  catalog: Model[];
  catalogWhole: boolean;
  last: string;
  job: Job | null;
  install: Install;
  /** When the running model is stopped if nobody uses it until then (0: it isn't), and after how many minutes unused that is. */
  stopsAt: number;
  idle: number;
  /** Builds others made, on Hugging Face (uncensored ones), and those got already. */
  suggested: { repo: string; title: string; about: string }[];
  customs: { label: string; repo: string; file: string }[];
  /** What it's doing, as every view says it (shared/strata.ts). */
  status: StrataStatus;
}
/** A context size as people say it: 131072 is "128k". */
export const kTokens = (n: number) =>
  n >= 1048576 && n % 1048576 === 0 ? `${n / 1048576}M` : `${Math.round(n / 1024)}k`;

/** What Strata's plan says of a context size (server/strata.ts, contextPlan): only its warnings, as it gives no memory figures. */
interface CtxPlan {
  model: string;
  context: number;
  warnings: string[];
}
const ctxPlans = new Map<number, CtxPlan | null>();
/** Whether Strata answered with a plan before (undefined: not asked yet). Without one (not installed, too old to plan)
 *  the line isn't there, not even "Asking…" for a moment. */
let ctxPlanning: boolean | undefined;
/** The line under the Context row: what Strata says of the chosen size before a model is started with it, asked a
 *  moment after the size last changed (a typed one is not asked on each key). Not there when Strata can't say. */
export function ContextPlan({ context }: { context: number }) {
  const { t } = useTranslation("settings");
  const [plan, setPlan] = useState<CtxPlan | null | "asking">(() => ctxPlans.get(context) ?? null);
  useEffect(() => {
    if (ctxPlans.has(context)) {
      setPlan(ctxPlans.get(context)!);
      return;
    }
    setPlan(ctxPlanning ? "asking" : null);
    let gone = false,
      slow: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      // (The first time it's not known whether Strata can plan: "Asking…" only once it takes a moment.)
      slow = setTimeout(() => {
        if (!gone && ctxPlanning !== false) setPlan("asking");
      }, 300);
      post<{ plan: CtxPlan | null }>("/api/strata/context-plan", { context }).then(
        (r) => {
          ctxPlans.set(context, r.plan);
          ctxPlanning = !!r.plan;
          if (!gone) {
            clearTimeout(slow);
            setPlan(r.plan);
          }
        },
        () => {
          if (!gone) {
            clearTimeout(slow);
            setPlan(null);
          }
        },
      );
    }, 600);
    return () => {
      gone = true;
      clearTimeout(timer);
      clearTimeout(slow);
    };
  }, [context]);
  if (!plan) return null;
  // (Only what's worth a word: a warning. That a size is fine, or that it's being asked, goes without saying.)
  if (plan === "asking") return null;
  const size = kTokens(plan.context),
    w = plan.warnings[0];
  if (!w) return null;
  // (Past what the model was trained on, said short; Strata's own words are in the tooltip.)
  const trained = /trained on \((\d+)K\)/i.exec(w)?.[1];
  const text = trained
    ? t("strata.ctxPlan.stretched", { size, model: plan.model, trained })
    : t("strata.ctxPlan.warning", { size, warning: w });
  return (
    <span className="warn small ctx-plan" title={t("strata.ctxPlan.tip", { warnings: plan.warnings.join("\n") })}>
      {text}
      {plan.warnings.length > 1 ? ` ${t("strata.ctxPlan.more", { count: plan.warnings.length - 1 })}` : ""}
    </span>
  );
}
/** The graphics card a model's description says it is made for, in GB: "for a 12 to 16 GB graphics card", "for a card
 *  of 32 GB or more", "on 20+ GiB cards", "an NVIDIA card with 16 GB or more". max is Infinity for "or more". null
 *  when the description names none. */
function madeFor(about: string): { min: number; max: number } | null {
  const noun = "(?:graphics cards?|cards?|GPUs?)",
    gb = "\\s*Gi?B";
  const m =
    about.match(new RegExp(`(\\d+)(\\+)?(?:\\s*(?:to|-|–)\\s*(\\d+))?${gb}\\s+${noun}(\\s+or more)?`, "i")) ||
    about.match(new RegExp(`${noun} (?:of|with) (\\d+)()()${gb}(\\s+or more)?`, "i"));
  // ("16% slower than Q2_0 on 12 GB cards" compares; it doesn't say what the model is made for.)
  if (!m || /\bthan\b[^;.]*$/i.test(about.slice(0, m.index))) return null;
  const min = Number(m[1]);
  return { min, max: m[2] || m[4] ? Infinity : Number(m[3]) || min };
}
/** How a model suits this computer, and whether that's a warning. Strata's own "fits" only means the model runs here,
 *  with whatever the graphics card can't hold kept in RAM (slower): so this goes by the card the model was made for,
 *  and without one says only that it runs. */
function fitOf(m: Model, cardGb: number): [text: string, warn: boolean] {
  if (m.fit === "disk") return [i18n.t("settings:strata.fit.disk"), true];
  const card = madeFor(m.about);
  if (card && cardGb && card.min > cardGb) return [i18n.t("settings:strata.fit.bigger", { size: card.min }), true];
  if (m.fit === "tight") return [i18n.t("settings:strata.fit.tight"), true];
  if (m.fit === "slower") return [i18n.t("settings:strata.fit.slower"), true];
  if (m.fit !== "fits") return [m.fitWords, !!m.fitWords];
  return [
    card && cardGb
      ? card.max >= cardGb
        ? i18n.t("settings:strata.fit.madeFor")
        : i18n.t("settings:strata.fit.fits")
      : i18n.t("settings:strata.fit.runs"),
    false,
  ];
}
/** A model file of a Hugging Face repository (server/strata-hf.ts): its size's name, its bytes, the name Strata will
 *  list it as, and whether it's here already. */
interface HfFile {
  file: string;
  size: number;
  quant: string;
  label: string;
  here: boolean;
}
interface Plan {
  family: string;
  model: string;
  title: string;
  sizeGb: number;
  download: string;
  warnings: string[];
}

/** `children`: the settings that belong to Strata itself (starting its last model, its address), under its status. */
export function StrataPanel({
  onChanged,
  idle,
  children,
}: {
  onChanged: () => void;
  /** The setting "keep the model loaded", in minutes (0: always), as the page has it now. */ idle?: number;
  children?: ReactNode;
}) {
  const { t } = useTranslation("settings");
  const [tab, setTab] = useState<"have" | "find">("have");
  const [info, setInfo] = useState<Info | null>(null);
  const [q, setQ] = useState("");
  const [plan, setPlan] = useState<Plan | "loading" | null>(null);
  const [note, setNote] = useState("");
  /** The model browser: what's typed to narrow it, and the families open in it. */
  const [find, setFind] = useState("");
  const [open, setOpen] = useState<string[]>(["qwen4-35b-a3b"]);
  /** Builds others made: each repository's files once asked, the one being asked, and a repository typed in. */
  const [hf, setHf] = useState<Record<string, HfFile[] | "loading" | { error: string }>>({});
  const [hfOpen, setHfOpen] = useState<string[]>([]);
  const [repoTyped, setRepoTyped] = useState("");
  const listHf = (repo: string) => {
    setHf((h) => ({ ...h, [repo]: "loading" }));
    post<{ repo: string; files: HfFile[] }>("/api/strata/hf/list", { repo }).then(
      (r) => setHf((h) => ({ ...h, [repo]: r.files })),
      (e) => setHf((h) => ({ ...h, [repo]: { error: (e as Error).message } })),
    );
  };
  const toggleHf = (repo: string) => {
    setHfOpen((all) => (all.includes(repo) ? all.filter((x) => x !== repo) : [...all, repo]));
    if (!hf[repo] || (typeof hf[repo] === "object" && "error" in (hf[repo] as object))) listHf(repo);
  };
  const load = useCallback(
    () =>
      api<Info>("/api/strata")
        .then(setInfo)
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  // What it's doing, live (the look every view shares). When that changes (a model started, stopped, got), the lists
  // are read again, and the page's model list too.
  const now = useStrataNow(true);
  const turn = now ? `${now.state}|${now.model}|${now.serving.join()}` : "";
  const first = useRef(true);
  useEffect(() => {
    if (!turn) return;
    if (first.current) {
      first.current = false;
      return;
    }
    load();
    onChanged();
  }, [turn, load, onChanged]);
  const updated = useCallback(() => {
    load();
    onChanged();
    strataLook();
  }, [load, onChanged]);
  // While Strata installs: look every second.
  const installing = info?.install.phase === "running";
  useEffect(() => {
    if (!installing) return;
    const timer = setInterval(load, 1000);
    return () => {
      clearInterval(timer);
      onChanged();
    };
  }, [installing, load, onChanged]);

  if (!info) return <p className="muted">{t("strata.loading")}</p>;
  const act = async (work: () => Promise<unknown>) => {
    setNote("");
    // (A stop takes a while and says "Stopping" meanwhile: looked at at once, not only once it's done.)
    const soon = setTimeout(strataLook, 250);
    try {
      await work();
      await load();
      onChanged();
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      clearTimeout(soon);
      strataLook();
    }
  };
  // The state as every view says it; until the first look is back, what the page was loaded with.
  const status = now || info.status,
    st = status.state;
  const job = now?.job ?? info.job,
    working = st === "downloading" || st === "starting",
    paused = st === "paused",
    dl = status.download;
  const isJob = (family: string, model: string) =>
    !!job &&
    (working || paused) &&
    job.model.toLowerCase() === model.toLowerCase() &&
    (!family || !job.family || job.family === family);
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  /** The one running: the model Strata says it has loaded. */
  const isOn = (m: { id: string }) => st === "running" && same(status.model, m.id);
  const stopsAt = st === "running" && idle ? status.stopsAt : 0;
  const run = (family: string, model: string) => act(() => post("/api/strata/run", { family, model }));
  const startLast = () => act(() => post("/api/strata/start", {}));
  const stop = () => act(() => post("/api/strata/stop", {}));
  const restart = () => act(() => post("/api/strata/restart", {}));

  /** Take a model away entirely: its files go from the disk and its settings with them. The files another model uses
   *  stay (its run config says which those are); the model running now is stopped first. */
  const away = (m: { id: string }) => (
    <button
      className="icon-btn"
      title={t("strata.deleteTip", { model: m.id })}
      disabled={!info.managed || working || paused}
      onClick={async () => {
        if (
          !(await askConfirm({
            ask: t("strata.deleteConfirm", { model: m.id }),
            ok: t("common:actions.delete"),
            danger: true,
          }))
        )
          return;
        act(() =>
          post<{ gone: number; bytes: number }>("/api/strata/remove", { id: m.id }).then((r) =>
            setNote(t("strata.deleted", { size: gbs(r.bytes) })),
          ),
        );
      }}
    >
      <Trash2 />
    </button>
  );

  /** Run (or get and run), or how far that is, for one model. */
  const Get = ({ family, model, have, extra }: { family: string; model: string; have: boolean; extra?: ReactNode }) => {
    // (With the card above showing the download's bar and buttons, the row says only where it is, as "Running" does.)
    if (isJob(family, model) && dl)
      return (
        <span className={`state ${paused ? "" : "busy"} strata-row-state`} title={status.line || undefined}>
          {paused ? t("strata.pausedAt", { pct: pct(share(dl)) }) : pct(share(dl))}
        </span>
      );
    if (isJob(family, model))
      return (
        <span className="pull">
          <i>
            <em style={{ width: `${dl ? share(dl) : 3}%`, ...(paused ? { background: "var(--muted)" } : {}) }} />
          </i>
          <small title={status.line || undefined}>
            {dl
              ? paused
                ? t("strata.pausedAt", { pct: pct(share(dl)) })
                : pct(share(dl))
              : paused
                ? t("strata.paused")
                : t("strata.working")}
          </small>
          {!dl &&
            (paused ? (
              <button className="icon-btn" title={t("strata.resumeTip")} onClick={() => run(job!.family, job!.model)}>
                <Play />
              </button>
            ) : (
              <button
                className="icon-btn"
                title={t("strata.pauseTip")}
                onClick={() => act(() => post("/api/strata/pause", {}))}
              >
                <Pause />
              </button>
            ))}
          {!dl && (
            <button className="icon-btn" title={t("strata.cancelTip")} onClick={stop}>
              <X />
            </button>
          )}
        </span>
      );
    return (
      <span className="row" style={{ flexWrap: "nowrap" }}>
        <button
          className="btn small"
          disabled={working || !info.managed}
          title={have ? t("strata.runTip") : t("strata.getTip")}
          onClick={() => run(family, model)}
        >
          {have ? (
            <>
              <Play /> {t("strata.run")}
            </>
          ) : (
            <>
              <Download /> {t("strata.get")}
            </>
          )}
        </button>
        {extra}
      </span>
    );
  };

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

  const typed = q.trim().split(/\s+/).filter(Boolean),
    [tFamily, tModel] = typed.length > 1 ? typed : ["", typed[0] || ""];
  const check = () => {
    setNote("");
    setPlan("loading");
    post<Plan>("/api/strata/plan", { family: tFamily, model: tModel })
      .then(setPlan)
      .catch((e) => {
        setPlan(null);
        setNote((e as Error).message);
      });
  };

  const words = stateWords(status),
    on = info.models.find(isOn);
  const canStart = (st === "off" || st === "failed") && info.managed && info.models.some((m) => !m.problem);
  const where = info.installed
    ? [info.version ? `Strata ${info.version}` : "Strata", info.url.replace(/^https?:\/\//, "")].join(" · ")
    : t("strata.about");
  return (
    <>
      {/* What Strata is doing, said once, with what can be done about it right there. */}
      <div className="box strata-hero">
        <div className="strata-head">
          <span className={`strata-dot ${words.tone}`} aria-hidden />
          <span className="strata-what">
            <b title={status.error || undefined}>{info.installed ? words.text : t("strata.install.title")}</b>
            <small>
              {where}
              {stopsAt > 0 && info.managed && (
                <>
                  {" "}
                  ·{" "}
                  <span title={t("strata.stopsTip")}>
                    {stopsAt > Date.now() + 20_000
                      ? t("strata.stopsAt", { time: formatTime(stopsAt) })
                      : t("strata.stopsSoon")}
                  </span>
                </>
              )}
            </small>
          </span>
          {info.installed && info.managed && (
            <span className="strata-acts">
              {st === "running" && (
                <>
                  <button className="icon-btn" title={t("strata.restartTip")} disabled={working} onClick={restart}>
                    <RotateCw />
                  </button>
                  <button className="btn small" disabled={st !== "running"} onClick={stop}>
                    <Square /> {t("strata.stop")}
                  </button>
                </>
              )}
              {canStart && (
                <button
                  className="btn primary small"
                  onClick={startLast}
                  title={status.last ? t("strata.startTip", { model: status.last }) : undefined}
                >
                  <Play /> {t("strata.start")}
                </button>
              )}
            </span>
          )}
        </div>
        {!info.installed && (
          <div className="strata-install">
            <span className="muted">{t("strata.install.about")}</span>
            {info.install.canRun ? (
              <div className="row">
                <button
                  className="btn primary small"
                  disabled={info.install.phase === "running"}
                  onClick={() => act(() => post("/api/strata/install", {}))}
                >
                  <Download /> {info.install.phase === "running" ? t("installing") : t("strata.install.title")}
                </button>
                <span className="muted small">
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
                <a href="https://github.com/Niko1221/Strata/releases/latest" target="_blank" rel="noreferrer">
                  {t("strata.install.releases")} <ExternalLink />
                </a>
              </span>
            )}
          </div>
        )}
        {info.installed && !info.managed && <span className="muted small">{t("strata.remote")}</span>}
        {info.installed && info.managed && <ProgramUpdate api="/api/strata" name="Strata" onDone={updated} />}
        {/* A download under way or paused: how far, how fast, how long still, and its buttons. */}
        {info.installed && dl && (
          <div className="strata-dl">
            <i className="strata-bar">
              <em className={dl.paused ? "paused" : ""} style={{ width: `${share(dl)}%` }} />
            </i>
            <div className="strata-dl-foot">
              <small className="muted" title={dl.whole ? dl.file : t("strata.dl.file", { nth: dl.nth })}>
                {downloadLine(dl)}
              </small>
              {info.managed && job && (
                <span className="row">
                  {paused ? (
                    <button
                      className="icon-btn"
                      title={t("strata.resumeTip")}
                      onClick={() => run(job.family, job.model)}
                    >
                      <Play />
                    </button>
                  ) : (
                    <button
                      className="icon-btn"
                      title={t("strata.pauseTip")}
                      onClick={() => act(() => post("/api/strata/pause", {}))}
                    >
                      <Pause />
                    </button>
                  )}
                  <button className="icon-btn" title={t("strata.cancelTip")} onClick={stop}>
                    <X />
                  </button>
                </span>
              )}
            </div>
          </div>
        )}
        {st === "starting" && (
          <small className="muted strata-line">
            {status.line && status.line !== "Starting…" ? status.line : t("starting")}
          </small>
        )}
        {st === "failed" && (
          <span className="warn small">{t("strata.failed", { model: status.model, error: status.error })}</span>
        )}
        {/* The setting was changed while a model runs: it still has the context it was started with. */}
        {st === "running" && info.managed && info.context > 0 && info.context !== info.wanted && on && (
          <div className="strata-note">
            <span className="muted small">{t("strata.ctxRunning", { size: kTokens(info.context) })}</span>
            <button className="btn small" title={t("strata.ctxRestartTip")} onClick={() => run(on.family, on.model)}>
              <RotateCw /> {t("strata.ctxRestart", { size: kTokens(info.wanted) })}
            </button>
          </div>
        )}
      </div>

      {info.installed && (
        <>
          <div className="tabs">
            <button className={tab === "have" ? "on" : ""} onClick={() => setTab("have")}>
              {t("installed")} <b className="tab-n">{info.models.length}</b>
            </button>
            <button className={tab === "find" ? "on" : ""} onClick={() => setTab("find")}>
              {t("strata.findTab")}
            </button>
          </div>
          {tab === "have" && (
            <div className="box">
              <div className="rows">
                {info.models.map((m) => {
                  const on = isOn(m),
                    again = working && (isJob(m.family, m.model) || same(status.model, m.id));
                  return (
                    <div className="src" key={m.id}>
                      <b>{m.id}</b>
                      {on && !again ? (
                        <span className="row" style={{ flexWrap: "nowrap" }}>
                          <span className="state up">{t("strata.state.running")}</span>
                          {away(m)}
                        </span>
                      ) : (
                        <Get family={m.family} model={m.model} have extra={away(m)} />
                      )}
                      <small className={m.problem ? "warn" : ""}>
                        {m.problem ||
                          (again
                            ? st === "downloading"
                              ? t("strata.now.downloading", { model: "" }).trim()
                              : t("starting")
                            : on
                              ? t("strata.inMenu")
                              : st === "stopping" && same(status.model, m.id)
                                ? t("strata.now.stopping")
                                : t("status.notRunning"))}
                      </small>
                    </div>
                  );
                })}
                {/* A model being got that isn't installed yet: listed here too, with how far it is. */}
                {(working || paused) &&
                  job &&
                  !info.models.some((m) => isJob(m.family, m.model) || same(status.model, m.id)) && (
                    <div className="src">
                      <b>{status.model || job.model}</b>
                      <Get family={job.family} model={job.model} have={false} />
                      <small>
                        {st === "downloading" || paused
                          ? t("strata.now.downloading", { model: "" }).trim()
                          : t("starting")}
                      </small>
                    </div>
                  )}
                {!info.models.length && !(working || paused) && (
                  <div className="src">
                    <span className="muted">{t("noneYet")}</span>
                    <button className="btn small" onClick={() => setTab("find")}>
                      {t("strata.findTab")}
                    </button>
                  </div>
                )}
                {st === "running" && !info.models.some(isOn) && (
                  <div className="src">
                    <b>{status.model || t("strata.unnamed")}</b>
                    <span className="row" style={{ flexWrap: "nowrap" }}>
                      <span className="state up">{t("strata.state.running")}</span>
                      <button className="icon-btn" title={t("strata.stopTip")} disabled={!info.managed} onClick={stop}>
                        <Square />
                      </button>
                    </span>
                    <small>{t("strata.startedElsewhere")}</small>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "find" && (
            <div className="box">
              <div className="search-box">
                <Search />
                <input
                  value={find}
                  onChange={(e) => setFind(e.target.value)}
                  placeholder={info.catalogWhole ? t("strata.findPlaceholder") : t("strata.findQwenPlaceholder")}
                />
              </div>
              <div className="rows">
                {families.map((list) => {
                  const f = list[0],
                    shown = list.filter(matches),
                    isOpen =
                      open.includes(f.family) || found.length > 0 || ((working || paused) && job?.family === f.family),
                    sizes = list.map((m) => m.sizeGb).filter(Boolean);
                  return (
                    <div className="lib" key={f.family}>
                      <div className="src">
                        <b>{f.familyTitle}</b>
                        <button
                          className="link-btn"
                          style={{ gridRow: "1 / span 2", gridColumn: 2 }}
                          onClick={() =>
                            setOpen((all) =>
                              all.includes(f.family) ? all.filter((x) => x !== f.family) : [...all, f.family],
                            )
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
                        shown.map((m) => (
                          <div className="src size" key={m.id}>
                            <span>{m.model}</span>
                            {m.installed && !((working || paused) && isJob(m.family, m.model)) ? (
                              <span className="state up">{t("installed")}</span>
                            ) : (
                              <Get family={m.family} model={m.model} have={false} />
                            )}
                            <small className={fitOf(m, info.gpu?.memGb || 0)[1] ? "warn" : ""}>
                              {[
                                m.sizeGb
                                  ? t("strata.download.size", {
                                      size: formatNumber(m.sizeGb, {
                                        minimumFractionDigits: 1,
                                        maximumFractionDigits: 1,
                                      }),
                                    })
                                  : "",
                                fitOf(m, info.gpu?.memGb || 0)[0],
                                m.recommended ? t("strata.recommended") : "",
                                m.experimental ? t("strata.experimental") : "",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                            <small>{m.about}</small>
                          </div>
                        ))}
                    </div>
                  );
                })}
                {!families.length && (
                  <div className="src">
                    <span className="muted">{t("strata.noMatch")}</span>
                  </div>
                )}
              </div>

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
                                    onClick={() =>
                                      act(() => post("/api/strata/hf/get", { repo: g.repo, file: f.file }))
                                    }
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
                                    onClick={() =>
                                      act(() => post("/api/strata/hf/get", { repo: g.repo, file: f.file }))
                                    }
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

              {!info.catalogWhole && (
                <>
                  <span className="sub">{t("strata.other.title")}</span>
                  <span className="muted">{t("strata.other.about")}</span>
                  <form
                    className="search-box"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (tModel) check();
                    }}
                  >
                    <Search />
                    <input
                      value={q}
                      onChange={(e) => {
                        setQ(e.target.value);
                        setPlan(null);
                      }}
                      placeholder={t("strata.other.placeholder")}
                    />
                  </form>
                  {plan === "loading" && <small className="muted">{t("strata.other.checking")}</small>}
                  {plan && plan !== "loading" && (
                    <div className="src">
                      <b>{plan.title}</b>
                      <Get family={plan.family} model={plan.model} have={false} />
                      <small>
                        {[
                          plan.sizeGb
                            ? t("strata.gb", {
                                size: formatNumber(plan.sizeGb, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
                              })
                            : "",
                          plan.download,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                      {plan.warnings.map((w) => (
                        <small className="warn" key={w} style={{ whiteSpace: "normal" }}>
                          {w}
                        </small>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
      {note && <span className="warn">{note}</span>}
      {info.installed && tab === "have" && children && (
        <>
          <span className="sub">{t("strata.settingsHead")}</span>
          <div className="box strata-settings">{children}</div>
        </>
      )}
    </>
  );
}
