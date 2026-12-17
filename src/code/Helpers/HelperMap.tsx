// The map of a chat's helpers: the chat at the left, each helper at the right; a click on one shows what it reported,
// what it was told and the steps it took.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslation } from "react-i18next";
import { ArrowLeft, X } from "lucide-react";
import { tokensShort } from "../../ContextRing";
import { StepsCode } from "../StepsCode";
import type { Props } from "./HelpersPill";
import { facts, nameOf, stateOf, words } from "./words";

/** Markdown's plugins, made once instead of anew on every render. */
const PLUGINS = [remarkGfm];

export function HelperMap({
  helpers,
  title,
  modelName,
  model,
  context,
  start,
  onClose,
}: Props & { start: string; onClose: () => void }) {
  const { t } = useTranslation("code");
  const dialog = useRef<HTMLDialogElement>(null);
  const [at, setAt] = useState<string | null>(start || null);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  const shown = useMemo(() => helpers.findIndex((h) => h.step.id === at), [helpers, at]);
  const h = shown >= 0 ? helpers[shown] : null;
  // On the body: the message box is a form, and a dialog in it would send with Enter.
  return createPortal(
    <dialog
      ref={dialog}
      className="dialog wide helpers"
      onClose={onClose}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === dialog.current) dialog.current?.close();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && h) {
          e.preventDefault();
          e.stopPropagation();
          setAt(null);
        }
      }}
    >
      <div className="dialog-in">
        <div className="dialog-head">
          {h && (
            <button type="button" className="icon-btn" title={t("helpers.backTip")} onClick={() => setAt(null)}>
              <ArrowLeft />
            </button>
          )}
          <h3 title={h ? nameOf(h, shown) : undefined}>
            {h ? (
              <>
                <i className={`hp-dot ${stateOf(h.step)}`} /> {nameOf(h, shown)}
              </>
            ) : (
              t("helpers.title")
            )}
          </h3>
          <button
            type="button"
            className="icon-btn"
            title={t("common:actions.close")}
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        {!h ? (
          <>
            <p className="hp-lead">{t("helpers.pill", { count: helpers.length })}</p>
            <div className="hp-map">
              <div className="hp-node hp-main">
                <b>
                  <i className={`hp-dot ${helpers.some((x) => stateOf(x.step) === "working") ? "working" : "done"}`} />{" "}
                  <span>{title || t("helpers.thisChat")}</span>
                </b>
                <small>
                  {[modelName(model), context ? t("helpers.context", { tokens: tokensShort(context.used) }) : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </div>
              <div className="hp-list">
                {helpers.map((x, i) => (
                  <button type="button" key={x.step.id} className="hp-node" onClick={() => setAt(x.step.id)}>
                    <b>
                      <i className={`hp-dot ${stateOf(x.step)}`} /> <span>{nameOf(x, i)}</span>
                    </b>
                    <small>
                      {stateOf(x.step) === "working" ? (
                        <span className="dots">{t("helpers.state.working")}</span>
                      ) : (
                        facts(x) || words(x.step)
                      )}
                    </small>
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className="hp-one">
            <p className="hp-lead">
              {[
                words(h.step),
                h.step.agent,
                h.model && modelName(h.model) !== h.step.agent
                  ? t("helpers.startedBy", { model: modelName(h.model) })
                  : "",
              ]
                .filter(Boolean)
                .join(" · ")}
              {facts(h) && (
                <>
                  <br />
                  {facts(h)}
                </>
              )}
            </p>
            {h.step.note && h.step.status !== "done" && <p className="hp-lead warn">{h.step.note}</p>}
            {h.step.output?.trim() ? (
              <div className="md hp-report">
                <Markdown remarkPlugins={PLUGINS}>{h.step.output.trim()}</Markdown>
              </div>
            ) : (
              <p className="hp-lead">
                {stateOf(h.step) === "working" ? t("helpers.noReportYet") : t("helpers.noReport")}
              </p>
            )}
            {h.step.prompt && (
              <details className="hp-more">
                <summary>{t("helpers.prompt")}</summary>
                <pre>{h.step.prompt.trim()}</pre>
              </details>
            )}
            <details className="hp-more" open={stateOf(h.step) === "working"}>
              <summary>{t("helpers.stepsTitle", { count: h.steps.length })}</summary>
              {h.steps.length ? (
                <div className="trail steps-trail">
                  {h.steps.map((s) => (
                    <StepsCode key={s.id} step={s} fresh={false} />
                  ))}
                </div>
              ) : (
                <p className="hp-lead">
                  {stateOf(h.step) === "working" ? t("helpers.noStepsYet") : t("helpers.noSteps")}
                </p>
              )}
            </details>
          </div>
        )}
      </div>
    </dialog>,
    document.body,
  );
}
