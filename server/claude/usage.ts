// The plan's limits as Claude Code's own /usage shows them, read in plain shape, and the warning they make for the chat.
import { control } from "./control";

export interface UsageLimit {
  name: string;
  /** Used, in percent. */ percent: number;
  resetsAt?: number;
  model?: string;
  near?: boolean;
}
export interface PlanUsage {
  /** "pro", "max", "team"…, "" when not said. */
  plan: string;
  limits: UsageLimit[];
  /** Paid usage beyond the plan, when it's turned on: money spent of the monthly cap. */
  extra?: { used: number; cap: number; currency: string; reached: boolean };
}

/** A reset time to the minute: the CLI's differ by microseconds from one answer to the next. */
const minute = (at: unknown) => {
  const ms = Date.parse(String(at || ""));
  return ms ? Math.round(ms / 60_000) * 60_000 : undefined;
};
const NAMES: Record<string, string> = {
  five_hour: "5-hour limit",
  seven_day: "weekly limit",
  seven_day_opus: "weekly Opus limit",
  seven_day_sonnet: "weekly Sonnet limit",
};

/** The CLI's answer in plain shape, or null when it has no plan limits (signed in with an API key, say). */
function readPlanUsage(answer: any): PlanUsage | null {
  const r = answer?.rate_limits;
  if (!r || answer.rate_limits_available === false) return null;
  const limits: UsageLimit[] = [];
  if (Array.isArray(r.limits) && r.limits.length) {
    for (const l of r.limits) {
      const percent = Number(l?.percent);
      if (!Number.isFinite(percent)) continue;
      const scope = String(l.scope?.model?.display_name || "");
      const name =
        l.kind === "session"
          ? "5-hour limit"
          : scope
            ? `weekly ${scope} limit`
            : l.group === "weekly"
              ? "weekly limit"
              : "plan limit";
      limits.push({
        name,
        percent,
        resetsAt: minute(l.resets_at),
        ...(scope ? { model: scope.toLowerCase() } : {}),
        ...(l.severity && l.severity !== "normal" ? { near: true } : {}),
      });
    }
  } else {
    for (const [key, name] of Object.entries(NAMES)) {
      const percent = r[key]?.utilization;
      if (typeof percent !== "number") continue;
      const model = /_(opus|sonnet)$/.exec(key)?.[1];
      limits.push({ name, percent, resetsAt: minute(r[key].resets_at), ...(model ? { model } : {}) });
    }
  }
  if (!limits.length) return null;
  const e = r.extra_usage,
    unit = 10 ** (Number(e?.decimal_places) || 0);
  const extra =
    e?.is_enabled && Number(e.monthly_limit) > 0
      ? {
          used: Number(e.used_credits) / unit || 0,
          cap: Number(e.monthly_limit) / unit,
          currency: String(e.currency || "USD"),
          reached: !!e.spend_limit_reached,
        }
      : undefined;
  return { plan: String(answer.subscription_type || ""), limits, ...(extra ? { extra } : {}) };
}

/** The warning for the chat's message box, from the plan's limits: the fullest one that counts for this model, once
 *  it's critical (80% used, or the service itself calls it close). */
export function planNotice(
  u: PlanUsage,
  model: string,
): { level: "warn" | "out"; text: string; resetsAt?: number; url?: string } | null {
  // "default" could be any model; a limit of another model doesn't concern "opus" or "sonnet".
  const mine = u.limits.filter((l) => !l.model || model === "default" || l.model.includes(model));
  const l = mine.filter((x) => x.near || x.percent >= 80).sort((a, b) => b.percent - a.percent)[0];
  if (!l) return null;
  const url = "https://claude.ai/settings/usage";
  if (l.percent < 100)
    return {
      level: "warn",
      text: `You've used ${Math.floor(l.percent)}% of your Claude ${l.name}`,
      resetsAt: l.resetsAt,
      url,
    };
  // Used up, but extra usage carries on where it's on and has money left.
  const x = u.extra && !u.extra.reached && u.extra.used < u.extra.cap ? u.extra : null;
  const money = (n: number) =>
    new Intl.NumberFormat("en", { style: "currency", currency: x?.currency || "USD" }).format(Math.max(0, n));
  return {
    level: x ? "warn" : "out",
    text: `You've reached your Claude ${l.name}${x ? `; now on extra usage (${money(x.used)} of ${money(x.cap)} spent)` : ""}`,
    resetsAt: l.resetsAt,
    url,
  };
}

const askUsage = async (): Promise<PlanUsage | null> => readPlanUsage(await control("get_usage"));

let lastUsage: { at: number; usage: Promise<PlanUsage | null> } | null = null;
/** The plan's limits now (asked at most every 30 seconds: each look starts Claude Code); null when they can't be had. */
export function claudePlanUsage(): Promise<PlanUsage | null> {
  if (!lastUsage || Date.now() - lastUsage.at > 30_000) lastUsage = { at: Date.now(), usage: askUsage() };
  return lastUsage.usage;
}
/** An answer has just used some of the limits: asked again next time. */
export function forgetPlanUsage() {
  lastUsage = null;
}
