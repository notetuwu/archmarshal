// What the server says of each AI's limits (/api/limits), and the small helpers their bars are drawn with.
import i18n from "i18next";
import { formatNumber, formatRelative } from "../../../i18n/format";

export interface UsageLimit {
  name: string;
  percent: number;
  resetsAt?: number;
  near?: boolean;
}
export type Limit = number | null;
export interface Limits {
  claude: {
    usage: {
      plan: string;
      limits: UsageLimit[];
      extra?: { used: number; cap: number; currency: string; reached: boolean };
    } | null;
  } | null;
  gemini: {
    limits: {
      project: string;
      billing: boolean | null;
      models: { model: string; perDay?: Limit; perMinute?: Limit; used: number }[];
      resetsAt: number;
    } | null;
    note: string;
    project: string;
  } | null;
  openrouter: { used: number; cap: number | null; left: number | null; freeTier: boolean } | { note: string } | null;
  unknown: ("anthropic" | "openai")[];
}

/** "Resets in 3 hours": when a limit starts afresh. */
export function until(at?: number) {
  if (!at) return "";
  return i18n.t("settings:limits.resets", { when: formatRelative(Math.max(at, Date.now())) });
}
/** A bar's colour: calm until it matters (from 80% used, or when the service calls it close), red only when it's used up. */
export const tone = (percent: number, near = false) => (percent >= 100 ? "out" : percent >= 80 || near ? "near" : "");
export const money = (n: number, currency = "USD") =>
  formatNumber(n, { style: "currency", currency, maximumFractionDigits: 2 });
