// The project's tests' settings, a dialog opened from the project's menu.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { TriangleAlert, X } from "lucide-react";
import { SEND_BACK_MOST, TEST_MINUTES, type ProjectTests } from "../../../shared/tests";

/** The project's tests: the command, whether they run after a turn, whether failures go back by themselves and how
 *  often, the time limit. Saved with Save (a command half typed would be run). */
export function TestsDialog({
  tests,
  error,
  onSave,
  onClose,
}: {
  tests?: ProjectTests;
  error: string;
  onSave: (t: ProjectTests | null) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("projects");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  const [command, setCommand] = useState(tests?.command || "");
  const [after, setAfter] = useState(!!tests?.afterTurn);
  const [back, setBack] = useState(tests?.sendBack || 0);
  const [times, setTimes] = useState(tests?.sendBack || 1);
  const [minutes, setMinutes] = useState(tests?.minutes || TEST_MINUTES);
  const save = () =>
    onSave(
      command.trim()
        ? { command: command.trim(), afterTurn: after, sendBack: after && back ? times : 0, minutes }
        : null,
    );
  return (
    <dialog
      ref={dialog}
      className="dialog pj-tests-set"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        className="dialog-in"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="dialog-head">
          <h3>{t("tests.dialog.title")}</h3>
          <button type="button" className="icon-btn" title={t("common:actions.close")} onClick={onClose}>
            <X />
          </button>
        </div>
        <p className="muted pj-tests-say">{t("tests.dialog.hint")}</p>
        <label className="field">
          <span>{t("tests.dialog.command")}</span>
          <input
            className="pj-tests-cmd"
            value={command}
            spellCheck={false}
            placeholder="npm test"
            maxLength={1000}
            onChange={(e) => setCommand(e.target.value)}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={after}
            disabled={!command.trim()}
            onChange={(e) => setAfter(e.target.checked)}
          />{" "}
          {t("tests.dialog.afterTurn")}
        </label>
        <div className={`pj-tests-back${after && command.trim() ? "" : " off"}`}>
          <label className="check" title={t("tests.dialog.backTip")}>
            <input
              type="checkbox"
              checked={!!back}
              disabled={!after || !command.trim()}
              onChange={(e) => setBack(e.target.checked ? times : 0)}
            />{" "}
            {t("tests.dialog.back")}
          </label>
          <div className="seg" role="radiogroup" aria-label={t("tests.dialog.timesAria")}>
            {Array.from({ length: SEND_BACK_MOST }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={times === n}
                className={times === n ? "on" : ""}
                disabled={!after || !back || !command.trim()}
                onClick={() => {
                  setTimes(n);
                  setBack(n);
                }}
              >
                {n}
              </button>
            ))}
          </div>
          <span className="muted">{t("tests.dialog.times", { count: times })}</span>
        </div>
        <div className="pj-tests-limit">
          <span>{t("tests.dialog.limit")}</span>
          <div className="seg" role="radiogroup" aria-label={t("tests.dialog.limit")}>
            {[1, 5, 15, 30].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={minutes === n}
                className={minutes === n ? "on" : ""}
                onClick={() => setMinutes(n)}
              >
                {t("tests.dialog.minutes", { count: n })}
              </button>
            ))}
          </div>
        </div>
        {error && (
          <div className="msg-error">
            <TriangleAlert /> <span>{error}</span>
          </div>
        )}
        <div className="dialog-foot">
          <span className="fill" />
          <button type="button" className="btn" onClick={onClose}>
            {t("common:actions.cancel")}
          </button>
          <button type="submit" className="btn primary">
            {t("common:actions.save")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
