// One model's button on Strata's page: run it, or get and run it, or how far that is with its pause and cancel.
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Download, Pause, Play, X } from "lucide-react";
import { post } from "../../../api";
import { pct, share } from "../../../strataWords";
import type { Strata } from "./state";

interface Props {
  s: Strata;
  family: string;
  model: string;
  have: boolean;
  extra?: ReactNode;
}

/** Run (or get and run), or how far that is, for one model. */
export function GetButton({ s, family, model, have, extra }: Props) {
  const { t } = useTranslation("settings");
  const { info, status, job, working, paused, dl, isJob, run, stop, act } = s;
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
}
