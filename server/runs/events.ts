// Reading a turn's events: what its helpers and the chat are doing, and keeping them short for pages that come later.
import type { HelperRun } from "../../shared/projects";
import type { ChatEvent } from "../../shared/types";
import { states, tell, type Live } from "./state";

/** A turn's helpers as they stand, from its events: what each is called, whether it works, waits, is through or
 *  failed, and the step it's on (its steps say whose they are with `parent`). `was`: as they were told last. */
export function helpersIn(events: ChatEvent[], was: HelperRun[] = []): HelperRun[] {
  const steps = events.flatMap((e) => (e.type === "code" ? [e.part] : []));
  return steps
    .filter((s) => s.kind === "agent" && (s.tool === "Task" || s.tool === "Agent") && s.status !== "asking")
    .map((s) => {
      const own = steps.filter((x) => x.parent === s.id),
        asks = own.find((x) => x.status === "asking"),
        on = asks || own.findLast((x) => x.status === "running") || own.at(-1);
      const state = s.status === "running" ? (asks ? "waiting" : "working") : s.status === "done" ? "done" : "error",
        had = was.find((x) => x.id === s.id);
      const doing =
        state === "error"
          ? s.note
          : state === "done"
            ? undefined
            : on?.tool === "SubagentHandback"
              ? "Reporting back"
              : on?.label;
      return {
        id: s.id,
        name: (s.name || s.label).slice(0, 100),
        state,
        ...(doing ? { doing: doing.slice(0, 200) } : {}),
        since: had?.state === state ? had.since : Date.now(),
      };
    });
}

/** What an event says the chat is doing. */
export function doingOf(run: Live, ev: ChatEvent) {
  const s = states.get(run.chatId);
  if (!s || (s.state !== "working" && s.state !== "waiting")) return;
  if (ev.type === "code") {
    const p = ev.part;
    if (p.kind === "agent" || p.parent) tell(run.chatId, { helpers: helpersIn(run.events, s.helpers) });
    if (p.status === "asking")
      tell(run.chatId, {
        state: "waiting",
        doing:
          p.kind === "question"
            ? "Waiting for your answer"
            : p.kind === "plan"
              ? "Waiting for you to look at its plan"
              : `Waiting for your OK: ${p.label}`,
      });
    else if (p.status === "running") {
      if (s.state !== "waiting") tell(run.chatId, { doing: p.label });
    }
    // (Answered, or done: it works on, unless another step still asks.)
    else if (s.state === "waiting" && !run.events.some((e) => e.type === "code" && e.part.status === "asking"))
      tell(run.chatId, { state: "working", doing: undefined });
  } else if (ev.type === "tool" && ev.part.status === "asking")
    tell(run.chatId, { state: "waiting", doing: `Waiting for your OK: ${ev.part.ask || ev.part.label}` });
  // (One of Archmarshal's own tools was answered, own/tools.ts: it works on.)
  else if (
    ev.type === "tool" &&
    s.state === "waiting" &&
    !run.events.some((e) => (e.type === "tool" || e.type === "code") && e.part.status === "asking")
  )
    tell(run.chatId, { state: "working", doing: ev.part.label });
  else if (s.state === "waiting") return;
  else if (ev.type === "tool" && ev.part.status === "running") tell(run.chatId, { doing: ev.part.label });
  else if (ev.type === "research" && ev.part.status === "running")
    tell(run.chatId, { doing: ev.part.note || "Researching" });
  else if (ev.type === "rate" && ev.doing) tell(run.chatId, { doing: ev.doing });
  else if (ev.type === "text" && s.doing !== "Writing") tell(run.chatId, { doing: "Writing" });
  else if (ev.type === "thinking" && s.doing !== "Thinking" && s.doing !== "Writing")
    tell(run.chatId, { doing: "Thinking" });
}

/** Keeps an event for pages that come later, without the list growing with every word: text is joined to the text
 *  before it, a step's newer state takes the place of its older one, only the last speed is kept. */
export function keep(events: ChatEvent[], ev: ChatEvent) {
  const last = events.at(-1);
  if ((ev.type === "text" || ev.type === "thinking") && last?.type === ev.type) {
    events[events.length - 1] = { type: ev.type, delta: last.delta + ev.delta };
    return;
  }
  if (ev.type === "code" || ev.type === "tool" || ev.type === "research") {
    const at = events.findIndex((e) => e.type === ev.type && (e as typeof ev).part.id === ev.part.id);
    if (at >= 0) {
      events[at] = structuredClone(ev);
      return;
    }
    events.push(structuredClone(ev));
    return;
  }
  if (ev.type === "rate" || ev.type === "context") {
    const at = events.findIndex((e) => e.type === ev.type);
    if (at >= 0) events.splice(at, 1);
  }
  events.push(ev);
}
