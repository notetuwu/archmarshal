// A Gemini key's exact limits per model, read from its Google Cloud project (with the Google account connected for
// that), and what the portal used of them today. The trip planner's server/ai/gemini-quotas.ts, moved here.
import { keyModels } from "../ai";
import { clientForCopy, cloudAccount, gmailToken } from "../google";
import { readSettings } from "../store";
import { geminiUsed, quotaDay } from "../usage";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

const USAGE = "https://serviceusage.googleapis.com/v1beta1",
  BILLING = "https://cloudbilling.googleapis.com/v1",
  SERVICE = "generativelanguage.googleapis.com";
/** null: none on this tier; -1: unlimited. */
type Limit = number | null;
interface GeminiLimits {
  project: string;
  /** Billing is on for the project (null: couldn't be read). */ billing: boolean | null;
  models: {
    model: string;
    perDay?: Limit;
    perMinute?: Limit;
    /** Requests the portal sent today (only its own are known). */ used: number;
  }[];
  /** When Gemini's day starts afresh. */ resetsAt: number;
}

/** A model's limit in the quota list, which names models without "-preview" and the like; undefined: not listed. */
function limitFor(list: Record<string, Limit>, model: string): Limit | undefined {
  for (const n of [
    model,
    model.replace(/-preview(-[\w.-]+)?$/, ""),
    model.replace(/-(exp|experimental)(-[\w.-]+)?$/, ""),
    model.replace(/-\d{3}$/, ""),
  ])
    if (n in list) return list[n];
  return undefined;
}

/** The project the key's limits are read from: the one entered, else the sign-in ID's own (a Google client ID starts
 *  with its project's number). */
export const geminiProject = () =>
  readSettings().ai.geminiProject || clientForCopy()?.id.match(/^(\d{6,20})-/)?.[1] || "";

/** What Google said, in words that say what to do. */
function explain(what: string, status: number, json: any, project: string) {
  const msg = String(json?.error?.message || ""),
    all = `${msg} ${JSON.stringify(json?.error?.details || [])}`;
  if (/insufficient authentication scopes|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(all))
    return "The Google sign-in doesn't allow this yet. Sign in again (Settings → Accounts) and tick every box on Google's page.";
  if (/SERVICE_DISABLED|has not been used|is disabled/i.test(all))
    return `The ${what} API isn't switched on for project ${project}. Switch it on in the Google Cloud Console, wait a minute, then look again.`;
  if (status === 403)
    return `This Google account may not read project ${project} (${msg.slice(0, 120) || "permission denied"}). Is it the project of your Gemini key, and are you signed in with its owner?`;
  if (status === 404) return `Google has no project ${project}. Check the project entered here.`;
  return `${what}: Google answered ${status}${msg ? `: ${msg.slice(0, 160)}` : ""}`;
}

/** Reads the quota list (Service Usage's metrics) into requests a day and a minute per model, for the tier that applies. */
function readQuotas(metrics: any[], billing: boolean | null) {
  const perDay: Record<string, Limit> = {},
    perMinute: Record<string, Limit> = {};
  const free = billing !== true;
  for (const m of metrics) {
    const metric = String(m.metric || "")
      .split("/")
      .pop()!;
    // Requests to generate content per model, not tokens, grounding, files…
    if (
      /free_tier/.test(metric) !== free ||
      !/^generate_(content_(free_tier_|paid_tier_(\d_)?)?requests|requests_per_model(_per_day)?)$/.test(metric)
    )
      continue;
    for (const l of m.consumerQuotaLimits || []) {
      const unit = String(l.unit || "");
      if (!unit.includes("{model}")) continue;
      const into = unit.includes("/d/") ? perDay : unit.includes("/min/") ? perMinute : null;
      if (!into) continue;
      for (const b of l.quotaBuckets || []) {
        const model = b.dimensions?.model;
        if (!model) continue;
        const n = Number(b.effectiveLimit ?? 0),
          value: Limit = Number.isFinite(n) && n !== 0 ? n : null;
        // Several paid metrics may list the same model: the largest is what the project gets at least.
        if (!(model in into) || (value ?? 0) > (into[model] ?? 0) || value === -1) into[model] = value;
      }
    }
  }
  return { perDay, perMinute };
}

async function cloudGet(email: string, url: string): Promise<{ status: number; json: any }> {
  const { token } = await gmailToken(email, "cloud");
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

export type GeminiView = { limits: GeminiLimits | null; note: string };
let geminiKept: { at: number; key: string; view: GeminiView } | null = null;
async function gemini(fresh: boolean): Promise<GeminiView> {
  const email = cloudAccount(),
    project = geminiProject();
  if (!email)
    return {
      limits: null,
      note: "To see this key's exact limits, connect a Google account with its Google Cloud projects (Settings → Accounts): the one that owns the key's project.",
    };
  if (!project) return { limits: null, note: "Enter the Google Cloud project your Gemini key is in." };
  const key = `${email}|${project}`;
  if (!fresh && geminiKept && geminiKept.key === key && Date.now() - geminiKept.at < 10 * 60_000)
    return geminiKept.view;
  let view: GeminiView;
  try {
    const b = await cloudGet(email, `${BILLING}/projects/${project}/billingInfo`);
    const billing = b.status === 200 ? b.json.billingEnabled === true : null;
    const metrics: any[] = [];
    let page = "";
    do {
      const r = await cloudGet(
        email,
        `${USAGE}/projects/${project}/services/${SERVICE}/consumerQuotaMetrics?pageSize=200${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`,
      );
      if (r.status !== 200) throw new Error(explain("Service Usage", r.status, r.json, project));
      metrics.push(...(r.json.metrics || []));
      page = r.json.nextPageToken || "";
    } while (page);
    const { perDay, perMinute } = readQuotas(metrics, billing);
    // Only the models this key can use, and of those the ones this tier allows any requests for.
    const mine = await keyModels("gemini").catch(() => [] as string[]);
    const models = mine
      .map((model) => ({ model, perDay: limitFor(perDay, model), perMinute: limitFor(perMinute, model), used: 0 }))
      .filter(
        (m) => (m.perDay !== undefined && m.perDay !== null) || (m.perMinute !== undefined && m.perMinute !== null),
      )
      .sort((a, b) => a.model.localeCompare(b.model));
    view = {
      limits: { project, billing, models, resetsAt: 0 },
      note: b.status === 200 ? "" : explain("Cloud Billing", b.status, b.json, project),
    };
  } catch (e) {
    view = { limits: null, note: errMsg(e) };
  }
  geminiKept = { at: Date.now(), key, view };
  return view;
}
/** The same, with what was used today filled in (that changes with every request, the limits don't). */
export async function geminiNow(fresh: boolean): Promise<GeminiView> {
  const v = await gemini(fresh);
  return v.limits
    ? {
        ...v,
        limits: {
          ...v.limits,
          resetsAt: quotaDay().resetAt,
          models: v.limits.models.map((m) => ({ ...m, used: geminiUsed(m.model) })),
        },
      }
    : v;
}
