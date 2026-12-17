// A helper in the answer, as a card of its own: what it's called, what it was told, and what it's doing right now.
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { Ban, Bot, ChevronRight, LoaderCircle, TriangleAlert } from "lucide-react";
import type { CodeStep } from "../../../shared/code";
import { HelperMapHost, type Helper } from "./model";
import { facts, nameOf, stateOf, words } from "./words";

/** A helper in the answer, as Claude Code's VS Code extension shows an agent: its name, what it was told (its first
 *  lines; a click shows all), and a line that follows it: the step it is on while it works, then how long it took,
 *  its tokens and steps, or that it failed; with a way to open it in the map. `compact`: it's a line of its own
 *  (finished, among many, or the answer is through), opened with a click. */
export function HelperStep({ step: s, fresh, compact }: { step: CodeStep; fresh: boolean; compact: boolean }) {
  const { t } = useTranslation("code");
  const map = useContext(HelperMapHost);
  const at = map.helpers.findIndex((x) => x.step.id === s.id),
    h: Helper = map.helpers[at] || { step: s, steps: [], model: "" };
  const state = stateOf(s),
    working = state === "working",
    failed = state === "failed";
  // Folded or open by hand wins over what the trail says; one at work is always open.
  const [hand, setHand] = useState<boolean | null>(null);
  const one = !working && (hand ?? compact);
  const [all, setAll] = useState(false);
  // (While its call is still arriving it has no name yet: "Helper" alone, not "Helper Helper 4".)
  const name = s.name || (working ? "" : nameOf(h, Math.max(0, at))),
    told = (s.prompt || "").trim();
  const now = h.steps.findLast((x) => x.status === "running" || x.status === "asking") || h.steps.at(-1);
  const line = working ? (
    now ? (
      <>
        <span className="hp-status-what">
          {now.status === "asking" ? t("helpers.now.asking") : t("helpers.now.working")}
        </span>{" "}
        <span className={now.status === "running" ? "dots" : ""}>{now.label}</span>
      </>
    ) : (
      <span className="dots">{t("helpers.now.starting")}</span>
    )
  ) : (
    <>
      {[words(s), facts(h)].filter(Boolean).join(" · ")}
      {failed && s.note && s.note !== "Stopped" ? <> · {s.note}</> : null}
    </>
  );
  const toggle = () => {
    if (!working) setHand(!one);
  };
  return (
    <div
      className={`trail-step steps-step hp-step k-agent ${s.status}${working ? " now" : ""}${failed ? " error" : ""}${one ? " one" : ""}${fresh ? " fresh" : ""}`}
    >
      <span className="trail-dot">
        {working ? (
          <LoaderCircle className="spin" />
        ) : s.status === "denied" ? (
          <Ban />
        ) : failed ? (
          <TriangleAlert />
        ) : (
          <Bot />
        )}
      </span>
      <div className="trail-body steps-body">
        <div
          className={`steps-line hp-head${working ? "" : " can"}${one ? "" : " open"}`}
          onClick={working ? undefined : toggle}
        >
          {working ? (
            <span className="hp-kind">{t("helpers.kind")}</span>
          ) : (
            <button
              type="button"
              className="hp-kind"
              aria-expanded={!one}
              title={one ? t("helpers.expandTip") : t("helpers.collapseTip")}
              onClick={(e) => {
                e.stopPropagation();
                toggle();
              }}
            >
              {t("helpers.kind")}
            </button>
          )}
          {name && (
            <span className="hp-name" title={name}>
              {name}
            </span>
          )}
          {s.agent && !one && <small className="steps-note-in">{s.agent}</small>}
          {one && <small className="steps-note-in hp-facts">{s.status === "done" ? facts(h) || line : line}</small>}
          <span className="steps-fill" />
          {!working && <ChevronRight className="steps-chev" aria-hidden="true" />}
        </div>
        {!one && (
          <>
            {told && (
              <div
                className={`steps-card hp-told${all ? " all" : ""}`}
                role="button"
                tabIndex={0}
                aria-expanded={all}
                title={all ? t("helpers.lessTip") : t("helpers.moreTip")}
                onClick={() => {
                  if (!getSelection()?.toString()) setAll(!all);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setAll(!all);
                  }
                }}
              >
                <span className="hp-in" aria-label={t("helpers.prompt")}>
                  {t("helpers.in")}
                </span>
                <pre>{all ? told : told.replace(/\n\s*\n/g, "\n")}</pre>
              </div>
            )}
            <div className={`hp-status${failed ? " warn" : ""}`}>
              <i className={`hp-dot ${state}`} />
              <span className="hp-status-line" title={working && now ? now.label : undefined}>
                {line}
              </span>
              <button type="button" className="hp-open" onClick={() => map.open(s.id)}>
                {t("helpers.transcript")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
