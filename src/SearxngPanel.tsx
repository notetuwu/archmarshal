// Settings → Web search: SearXNG on this computer, as steps: Docker installed → Docker running → SearXNG downloaded →
// running → answering searches. Each step shows done, busy, waiting or failed, with the one button that gets it
// further (set it up, start it). It follows a set-up or start running in the background until it's done. The trip
// planner's SearXNG panel, moved here.
import { askConfirm } from "./Ask";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Download, ExternalLink, Power, RefreshCw, TriangleAlert } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { api, post } from "./api";

interface Info {
  installed: boolean;
  running: boolean;
  answering: boolean;
  container: string;
  docker: "missing" | "stopped" | "ok";
  url: string;
  busy: boolean;
  platform: string;
  job: {
    action: "install" | "start" | "uninstall";
    step: string;
    stage?: string;
    done: boolean;
    error?: string;
  } | null;
}
type StepState = "done" | "active" | "todo" | "error";
const STEPS = [
  { stage: "docker-install", label: "searxng.steps.dockerInstalled", hint: "searxng.steps.dockerInstalledHint" },
  { stage: "docker-start", label: "searxng.steps.dockerRunning", hint: "searxng.steps.dockerRunningHint" },
  { stage: "pull", label: "searxng.steps.downloaded", hint: "searxng.steps.downloadedHint" },
  { stage: "run", label: "searxng.steps.running", hint: "searxng.steps.runningHint" },
  { stage: "wait", label: "searxng.steps.answering", hint: "searxng.steps.answeringHint" },
];

/** Each step's state: from what's there now, or while a set-up or start runs, from where it has got to. */
function stepStates(s: Info): StepState[] {
  const there = [s.docker !== "missing", s.docker === "ok", !!s.container, s.running, s.answering];
  const job = s.job,
    at = job && job.action !== "uninstall" ? STEPS.findIndex((x) => x.stage === job.stage) : -1;
  if (job && !job.done && at >= 0)
    return STEPS.map((_, i) => (i < at ? "done" : i === at ? "active" : there[i] ? "done" : "todo"));
  if (job?.done && job.error && at >= 0) return STEPS.map((_, i) => (i < at ? "done" : i === at ? "error" : "todo"));
  return there.map((t) => (t ? "done" : "todo"));
}

export function SearxngPanel({ brand: _brand }: { brand: string }) {
  const { t } = useTranslation("settings");
  const [info, setInfo] = useState<Info | null>(null);
  const [failed, setFailed] = useState("");
  const started = useRef(false);
  const load = useCallback(
    () =>
      api<Info>("/api/searxng")
        .then((s) => {
          setInfo(s);
          setFailed("");
        })
        .catch((e) => setFailed((e as Error).message)),
    [],
  );
  const act = useCallback(
    (action: "install" | "start" | "uninstall") =>
      post<Info>(`/api/searxng/${action}`, {})
        .then(setInfo)
        .catch((e) => setFailed((e as Error).message)),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  const busy = !!info?.busy;
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(load, 1200);
    return () => clearInterval(timer);
  }, [busy, load]);
  // Set up but not running (Docker closed, after a restart of the computer): started straight away, once per showing.
  useEffect(() => {
    if (
      info &&
      !started.current &&
      !info.busy &&
      info.installed &&
      !info.answering &&
      info.docker !== "missing" &&
      !info.job?.error
    ) {
      started.current = true;
      act("start");
    }
  }, [info, act]);

  if (!info) return <p className="muted">{failed || t("searxng.loading")}</p>;
  const states = stepStates(info),
    job = info.job;
  let msg: React.ReactNode,
    button: React.ReactNode = null;
  if (busy)
    msg = (
      <>
        <span className="sx-spin" /> {job!.step}
      </>
    );
  else if (job?.error) {
    msg = (
      <span className="warn">
        <TriangleAlert /> {job.error}
      </span>
    );
    button = (
      <button className="btn small" onClick={() => act(info.installed ? "start" : "install")}>
        <RefreshCw /> {t("common:actions.tryAgain")}
      </button>
    );
  } else if (info.answering)
    msg = (
      <span className="sx-ok">
        <Check /> <Trans t={t} i18nKey="searxng.ready" values={{ url: info.url }} components={{ code: <code /> }} />
      </span>
    );
  else if (info.installed) {
    msg =
      info.docker === "missing"
        ? t("searxng.dockerGone")
        : info.docker === "ok"
          ? t("searxng.notRunning")
          : t("searxng.dockerNotRunning");
    button =
      info.docker === "missing" ? (
        <button className="btn primary small" onClick={() => act("install")}>
          <Download /> {t("searxng.reinstallDocker")}
        </button>
      ) : (
        <button className="btn primary small" onClick={() => act("start")}>
          <Power /> {t("searxng.start")}
        </button>
      );
  } else if (info.docker === "missing" && info.platform !== "win32") {
    msg = t("searxng.needDocker");
    button = (
      <>
        <a
          className="btn small"
          href="https://www.docker.com/products/docker-desktop/"
          target="_blank"
          rel="noreferrer"
        >
          <Download /> {t("searxng.getDocker")} <ExternalLink />
        </a>
        <button className="btn primary small" onClick={() => act("install")}>
          {t("searxng.setUp")}
        </button>
      </>
    );
  } else {
    msg = info.docker === "missing" ? t("searxng.installsDocker") : t("searxng.installsSearxng");
    button = (
      <button className="btn primary small" onClick={() => act("install")}>
        <Download /> {t("searxng.setUp")}
      </button>
    );
  }
  return (
    <>
      <ol className="sx-steps">
        {STEPS.map((x, i) => (
          <li key={x.stage} className={states[i]}>
            <span className="sx-icon">
              {states[i] === "done" ? (
                <Check />
              ) : states[i] === "active" ? (
                <span className="sx-spin" />
              ) : states[i] === "error" ? (
                <TriangleAlert />
              ) : (
                i + 1
              )}
            </span>
            <b>{t(x.label)}</b>
            <small>{t(x.hint)}</small>
          </li>
        ))}
      </ol>
      <div className="sx-foot">
        <span className="sx-msg">{msg}</span>
        {button}
        {!busy && info.installed && (
          <button
            className="link-btn"
            title={t("searxng.removeTip")}
            onClick={async () => {
              if (await askConfirm({ ask: t("searxng.removeConfirm"), ok: t("common:actions.delete"), danger: true }))
                act("uninstall");
            }}
          >
            {t("common:actions.remove")}
          </button>
        )}
      </div>
      {failed && <span className="warn">{failed}</span>}
    </>
  );
}
