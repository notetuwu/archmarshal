// The page's log of conversation mode (data/logs/talk.log), for finding a fault afterwards.
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../store";

/** What the page's conversation mode did (voice/listen.ts talkLog): added to data/logs/talk.log, which is kept under
 *  about 2 MB. For finding a fault afterwards; it never leaves this computer. */
export function talkLogged(b: unknown) {
  const rows = Array.isArray((b as { rows?: unknown })?.rows)
    ? (b as { rows: { t?: number; a?: number; ev?: string; x?: string }[] }).rows.slice(0, 200)
    : [];
  if (!rows.length) return;
  try {
    const file = path.join(DATA, "logs", "talk.log");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size > 2_000_000) fs.renameSync(file, `${file}.old`);
    fs.appendFileSync(
      file,
      rows
        .map(
          (r) =>
            `${new Date(Number(r.t) || Date.now()).toISOString()} ${String(r.ev || "").slice(0, 40)} ${String(r.x || "")
              .slice(0, 600)
              .replace(/\s+/g, " ")}`,
        )
        .join("\n") + "\n",
    );
  } catch {
    /* a log that can't be written is no reason to fail */
  }
}
