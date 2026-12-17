// The version of a local model program and its one-click update, under its status in Settings → Local models (Strata,
// Ollama): whether a newer one is out, why it can't be updated right now, how far an update is, and what went wrong.
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, RotateCw } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { api, post } from "./api";
import type { ProgramUpdateStatus } from "../shared/program-update";

export function ProgramUpdate({
  api: base,
  name,
  onDone,
}: {
  api: "/api/strata" | "/api/ollama";
  name: string;
  /** An update ended: the panel reads itself again. */ onDone: () => void;
}) {
  const { t } = useTranslation("settings");
  const [info, setInfo] = useState<ProgramUpdateStatus | null>(null);
  const [note, setNote] = useState("");
  const [checking, setChecking] = useState(false);
  const load = useCallback(
    () =>
      api<ProgramUpdateStatus>(`${base}/update`)
        .then(setInfo)
        .catch(() => {}),
    [base],
  );
  useEffect(() => {
    load();
  }, [load]);

  const running = info?.job.phase === "running",
    blocked = !!info?.blocked;
  // Under way: looked at every second. Held up by something: every few seconds, so the button comes back by itself.
  useEffect(() => {
    if (!running && !blocked) return;
    const timer = setInterval(load, running ? 1000 : 5000);
    return () => clearInterval(timer);
  }, [running, blocked, load]);
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !running) onDone();
    was.current = running;
  }, [running, onDone]);

  if (!info?.managed) return null;
  const { job } = info;
  const start = async () => {
    setNote("");
    try {
      await post(`${base}/update`, {});
    } catch (e) {
      setNote((e as Error).message);
    }
    await load();
  };
  const check = async () => {
    setNote("");
    setChecking(true);
    try {
      setInfo(await post<ProgramUpdateStatus>(`${base}/update/check`, {}));
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setChecking(false);
    }
  };
  const about = [
    info.installed ? t("programUpdate.version", { version: info.installed }) : t("programUpdate.unknown"),
    running
      ? ""
      : info.newer
        ? t("programUpdate.available", { version: info.latest })
        : info.newer === false
          ? t("programUpdate.current")
          : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="prog-update">
      <div className="prog-update-row">
        <small className="muted">{about}</small>
        <span>
          {!running && (
            <button className="icon-btn" title={t("programUpdate.check")} disabled={checking} onClick={check}>
              <RotateCw />
            </button>
          )}
          {/* (Offered too when the latest couldn't be asked: the update itself says what it finds.) */}
          {info.canRun && (running || info.newer !== false) && (
            <button
              className={`btn small ${info.newer ? "primary" : ""}`}
              disabled={running || blocked}
              title={info.blocked || undefined}
              onClick={start}
            >
              <Download /> {running ? t("programUpdate.updating") : t("programUpdate.update")}
            </button>
          )}
        </span>
      </div>
      {running && (
        <>
          {job.pct !== null && (
            <i>
              <em style={{ width: `${job.pct}%` }} />
            </i>
          )}
          <small className="muted" role="status">
            {job.step}
          </small>
        </>
      )}
      {!running && info.blocked && info.newer !== false && <small className="muted">{info.blocked}</small>}
      {!info.canRun && info.newer !== false && (
        <small>
          <Trans
            t={t}
            i18nKey="programUpdate.manual"
            values={{ command: info.command }}
            components={{ code: <code /> }}
          />
        </small>
      )}
      {job.phase === "done" && (
        <small className="muted" role="status">
          {t("programUpdate.done", { name })}
        </small>
      )}
      {job.phase === "error" && <span className="warn small">{t("programUpdate.failed", { error: job.error })}</span>}
      {info.checkError && !running && (
        <span className="warn small">{t("programUpdate.unchecked", { error: info.checkError })}</span>
      )}
      {note && <span className="warn small">{note}</span>}
    </div>
  );
}
