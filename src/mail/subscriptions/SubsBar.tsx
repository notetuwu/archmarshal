// The bar over Mail → Subscriptions: pick all, hide those left already, archive their mail too, and Unsubscribe
// (asked once more); then how many went and how many didn't.
import { Archive, CheckCircle2, MailMinus, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { key, type Sub } from "./subs";

interface Props {
  all: boolean;
  pickable: Sub[];
  chosen: Sub[];
  picked: Set<string>;
  setPicked: (p: Set<string>) => void;
  busy: boolean;
  doneCount: number;
  hideDone: boolean;
  setHideDone: (f: (h: boolean) => boolean) => void;
  archive: boolean;
  setArchive: (f: (a: boolean) => boolean) => void;
  asking: boolean;
  setAsking: (a: boolean) => void;
  go: () => void;
  okN: number;
  badN: number;
}

export function SubsBar(props: Props) {
  const { all, pickable, chosen, picked, setPicked, busy, doneCount, hideDone, setHideDone } = props;
  const { archive, setArchive, asking, setAsking, go, okN, badN } = props;
  const { t } = useTranslation("mail");
  return (
    <>
      <div className="subs-bar">
        <label className="check" title={t("subs.selectAllTip")}>
          <input
            type="checkbox"
            checked={all}
            disabled={!pickable.length || busy}
            onChange={() => setPicked(all ? new Set() : new Set([...picked, ...pickable.map(key)]))}
          />{" "}
          {t("subs.selectAll")}
        </label>
        <span className="muted">{chosen.length ? t("subs.selected", { count: chosen.length }) : ""}</span>
        <span className="fill" />
        {doneCount > 0 && (
          <button
            type="button"
            className={`subs-opt${hideDone ? " on" : ""}`}
            role="switch"
            aria-checked={hideDone}
            onClick={() => setHideDone((h) => !h)}
          >
            {t("subs.hideDone")}
            <i />
          </button>
        )}
        <button
          type="button"
          className={`subs-opt${archive ? " on" : ""}`}
          role="switch"
          aria-checked={archive}
          disabled={busy}
          onClick={() => setArchive((a) => !a)}
        >
          <Archive /> {t("subs.archive")}
          <i />
        </button>
        {asking ? (
          <span className="subs-ask">
            {t("subs.confirm", { count: chosen.length })}
            {chosen.some((s) => s.how === "mailto") ? ` ${t("subs.confirmMail")}` : ""}
            <button className="btn small primary" onClick={go}>
              {t("subs.yes")}
            </button>
            <button className="btn small" onClick={() => setAsking(false)}>
              {t("common:actions.cancel")}
            </button>
          </span>
        ) : (
          <button className="btn primary small" disabled={!chosen.length || busy} onClick={() => setAsking(true)}>
            <MailMinus />{" "}
            {busy
              ? t("subs.unsubscribing")
              : chosen.length
                ? t("subs.unsubscribeCount", { count: chosen.length })
                : t("subs.unsubscribe")}
          </button>
        )}
      </div>
      {(okN > 0 || badN > 0) && (
        <div className="subs-sum">
          {okN > 0 && (
            <span className="ok">
              <CheckCircle2 /> {t("subs.done", { count: okN })}
            </span>
          )}
          {badN > 0 && (
            <span className="warn">
              <TriangleAlert /> {t("subs.failed", { count: badN })}
            </span>
          )}
          {busy && <span className="dots" />}
        </div>
      )}
    </>
  );
}
