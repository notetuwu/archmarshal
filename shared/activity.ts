// What an app shows in the portal while it's busy (a plan being generated, a download, a sync): a short line and how
// far along it is. Shown as a filling ring where the app's dot is in the sidebar, and as a pill at the top of the page
// (the "island") while the person looks at something else. An app tells it from its page (postMessage) or from its
// server (POST /api/share/activity); see docs/apps.md.

export interface Activity {
  /** The app's id, and which of its tasks (an app can have several at once; "main" when it doesn't say). */
  app: string;
  id: string;
  /** What it's doing, in a few words ("Planning your trip"), and optionally a line more ("Writing day 3 of 8"). */
  label: string;
  detail?: string;
  /** How far along, 0 to 1; null when that isn't known (the ring turns instead of filling). */
  progress: number | null;
  state: "running" | "done" | "error";
  /** When it was last told (ms). */
  at: number;
  /** Told by the app's page or its server (a page that reloads takes its own with it). */
  from: "page" | "server";
}

/** How long a finished one stays to be seen, and how long a running one may go untold before it's taken as gone. */
export const LINGER = { done: 8_000, error: 20_000, running: 10 * 60_000 };

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** What an app sent, checked: an activity, "clear" (take it away), or null (not one). */
export function cleanActivity(app: string, from: Activity["from"], b: any): Activity | { clear: string } | null {
  if (!b || typeof b !== "object") return null;
  const id = str(b.id, 60) || "main";
  if (b.state === "clear") return { clear: id };
  const label = str(b.label, 80);
  if (!label) return null;
  const p = Number(b.progress);
  return {
    app,
    id,
    label,
    ...(str(b.detail, 160) ? { detail: str(b.detail, 160) } : {}),
    progress:
      b.progress == null || !Number.isFinite(p) ? null : Math.max(0, Math.min(1, p > 1 && p <= 100 ? p / 100 : p)),
    state: b.state === "done" || b.state === "error" ? b.state : "running",
    at: Date.now(),
    from,
  };
}
