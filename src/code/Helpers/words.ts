// How a helper is put in words: its name, its state, how long it took, its tokens and steps.
import i18n from "i18next";
import { formatNumber } from "../../i18n/format";
import type { CodeStep } from "../../../shared/code";
import { tokensShort } from "../../ContextRing";
import type { Helper } from "./model";

/** "3.2s", "49s", "2m 4s", "1h 12m" (as the language writes them). */
export function took(ms: number) {
  const s = ms / 1000,
    u = (n: number, unit: string, digits = 0) =>
      formatNumber(n, { style: "unit", unit, unitDisplay: "narrow", maximumFractionDigits: digits });
  if (s < 10) return u(s, "second", 1);
  if (s < 60) return u(Math.round(s), "second");
  if (s < 3600) return `${u(Math.floor(s / 60), "minute")} ${u(Math.round(s % 60), "second")}`;
  return `${u(Math.floor(s / 3600), "hour")} ${u(Math.round((s % 3600) / 60), "minute")}`;
}
export const stateOf = (s: CodeStep) =>
  s.status === "running" || s.status === "asking" ? "working" : s.status === "done" ? "done" : "failed";
// (Words made where they're shown: these run in render.)
export const words = (s: CodeStep) =>
  stateOf(s) === "working"
    ? i18n.t("code:helpers.state.working")
    : s.status === "done"
      ? i18n.t("code:helpers.state.done")
      : s.status === "denied"
        ? i18n.t("code:helpers.state.denied")
        : s.note === "Stopped"
          ? i18n.t("code:helpers.state.stopped")
          : i18n.t("code:helpers.state.failed");
export const nameOf = (h: Helper, i: number) => h.step.name || i18n.t("code:helpers.name", { n: i + 1 });
export const facts = (h: Helper) =>
  [
    h.step.ms != null && stateOf(h.step) !== "working" ? took(h.step.ms) : "",
    h.step.tokens ? i18n.t("code:helpers.tokens", { tokens: tokensShort(h.step.tokens) }) : "",
    h.steps.length ? i18n.t("code:helpers.steps", { count: h.steps.length }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
