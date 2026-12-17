// Requests counted here, for limits no service tells the use of: a Gemini key's requests a day per model. Google
// says how many a model may have (limits.ts reads that) but not how many were made, so each request the portal sends
// is counted, per model and per quota day (Gemini's day starts afresh at midnight Pacific time). Only what the portal
// itself sent is known: requests made with the same key elsewhere aren't in it.
import fs from "node:fs";
import path from "node:path";
import { DATA } from "./store";

const FILE = path.join(DATA, "cache", "gemini-usage.json");
const PACIFIC = "America/Los_Angeles";

/** Gemini's quota day ("2026-12-01"), and when the next one starts. */
export function quotaDay(now = new Date()) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: PACIFIC }).format(now);
  const [h, m, s] = new Intl.DateTimeFormat("en-GB", {
    timeZone: PACIFIC,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  })
    .format(now)
    .split(":")
    .map(Number);
  return { day, resetAt: Math.round((now.getTime() + (86400 - (h * 3600 + m * 60 + s)) * 1000) / 60_000) * 60_000 };
}

let kept: { day: string; models: Record<string, number> } | null = null;
function today() {
  const { day } = quotaDay();
  if (!kept) {
    try {
      kept = JSON.parse(fs.readFileSync(FILE, "utf8"));
    } catch {
      /* none yet */
    }
  }
  if (!kept || kept.day !== day || typeof kept.models !== "object") kept = { day, models: {} };
  return kept;
}

/** One request was sent to Gemini with this model. */
export function countGemini(model: string) {
  const t = today();
  t.models[model] = (t.models[model] || 0) + 1;
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(t));
  } catch {
    /* counted in memory */
  }
}
/** How many requests the portal sent with this model in today's quota day. */
export const geminiUsed = (model: string) => today().models[model] || 0;
