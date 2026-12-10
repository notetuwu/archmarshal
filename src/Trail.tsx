// What an answer did before and between its texts, step by step: it thought, it used a tool, it thought again. Each
// step is a line of its own with a round marker, and a thin line joins the markers.
import { useState } from "react";
import { BookOpen, Brain, LoaderCircle, Search, Telescope, TriangleAlert, Wrench } from "lucide-react";
import type { AppInfo, Part } from "../shared/types";
import { AppIcon } from "./icons";

/** The parts of an answer that are steps. (Its texts, its cards and a summary of older messages are not.) */
export type StepPart = Extract<Part, { type: "thinking" | "tool" | "research" }>;
export const isStep = (p: Part): p is StepPart => p.type === "thinking" || p.type === "tool" || p.type === "research";
/** A step: the part, its place among the answer's parts, and whether it is what the answer is doing right now. */
export interface Step { p: StepPart; at: number; now: boolean }

/** A trail longer than this shows its ends only: the last few steps while the answer is written, the first two and
 *  the last two after. */
const MOST = 6;

/** `live`: the answer is still being written. */
export function Trail({ steps, live, apps }: { steps: Step[]; live: boolean; apps: AppInfo[] }) {
  const [all, setAll] = useState(false);
  const folded = !all && steps.length > MOST, hidden = steps.length - 4;
  const head = folded ? (live ? [] : steps.slice(0, 2)) : steps, tail = folded ? steps.slice(live ? -4 : -2) : [];
  return (
    <div className="trail">
      {head.map((s) => <StepView key={s.at} s={s} fresh={live} apps={apps} />)}
      {folded && (
        <div className="trail-step fold">
          <span className="trail-dot" aria-hidden="true">…</span>
          <div className="trail-body"><button type="button" title="Show every step" onClick={() => setAll(true)}>{hidden} {live ? "earlier" : "more"} step{hidden === 1 ? "" : "s"}</button></div>
        </div>
      )}
      {tail.map((s) => <StepView key={s.at} s={s} fresh={live} apps={apps} />)}
    </div>
  );
}

function StepView({ s: { p, now }, fresh, apps }: { s: Step; fresh: boolean; apps: AppInfo[] }) {
  const cls = `trail-step${now ? " now" : ""}${fresh ? " fresh" : ""}`;
  if (p.type === "thinking") return (
    <div className={cls}>
      <span className="trail-dot">{now ? <LoaderCircle className="spin" /> : <Brain />}</span>
      <details className="trail-body" open={now}>
        <summary title={now ? undefined : "Show what it thought"}>{now ? <span className="dots">Thinking</span> : "Thought about it"}</summary>
        <pre className="trail-more">{p.text.trim()}</pre>
      </details>
    </div>
  );
  const failed = p.status === "error";
  if (p.type === "research") return (
    <div className={`${cls}${failed ? " error" : ""}`}>
      <span className="trail-dot">{now ? <LoaderCircle className="spin" /> : failed ? <TriangleAlert /> : <Telescope />}</span>
      <details className="trail-body">
        <summary title="Show what was searched for">
          {now ? <span className="dots">{p.note || "Researching"}</span>
            : failed ? `Research ended early${p.note ? `: ${p.note}` : ""}`
            : `Researched with ${p.queries.length} search${p.queries.length === 1 ? "" : "es"}, ${p.sources.length + p.skipped.length} pages opened`}
        </summary>
        <ul className="trail-more">{p.queries.map((q, i) => <li key={i}><Search /> {q}</li>)}</ul>
      </details>
    </div>
  );
  const app = apps.find((a) => a.id === p.app), words = `${app ? `${app.name} · ` : ""}${p.label}`;
  return (
    <div className={`${cls}${failed ? " error" : ""}`}>
      <span className="trail-dot">{now ? <LoaderCircle className="spin" /> : failed ? <TriangleAlert /> : p.app === "skills" ? <BookOpen /> : app ? <AppIcon name={app.icon} /> : <Wrench />}</span>
      <div className="trail-body line" title={p.note ? `${words} · ${p.note}` : undefined}>
        {now ? <span className="dots">{words}</span> : words}{p.note && <small> · {p.note}</small>}
      </div>
    </div>
  );
}
