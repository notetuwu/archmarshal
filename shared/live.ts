// The built copy (scripts/live.mjs) and its Rebuild button: GET /api/live, POST /api/live/rebuild (server/live.ts).
export interface LiveView {
  /** Whether this is the built copy, which can rebuild itself. */
  live: boolean;
  /** What it was built from (a commit of the folder as it was), and when this server started. */
  commit?: string;
  started: number;
  /** The last rebuild asked for: building, done, or failed (with why). */
  rebuild?: { at: number; state: "building" | "done" | "failed"; error?: string };
  /** Chats with a turn going, which a rebuild cuts off. */
  working: number;
}
