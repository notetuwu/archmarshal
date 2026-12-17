// The terminal tools' shared helpers: reading what a model said, the limits of a command, and a terminal's output as
// plain text.
import type { SavedTerm } from "../../../shared/term";

export const str = (description: string) => ({ type: "string", description });
export const text = (v: unknown, max = 200) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u001f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";
export const sshOf = (k: SavedTerm) => `${k.user}@${k.host}${k.port ? `:${k.port}` : ""}`;

/** How much of what a command printed comes back to the model, and how long it may run at most. */
export const MOST_OUT = 12_000,
  MOST_WAIT = 300;

// ---- What a terminal printed, as plain text ----------------------------------------------------------------------------

/** A terminal's output as it would read on screen, roughly: its escape codes (colours, the cursor) taken out, a jump of
 *  the cursor to a line made a new line, a move to the right made spaces, and a line that was written over (\r) as it
 *  ended up. */
export function plain(raw: string): string {
  const s = raw
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-9;?]*[Hf]/g, "\n")
    .replace(/\x1b\[(\d*)C/g, (_, n) => " ".repeat(Math.min(200, Number(n) || 1)))
    .replace(/\x1b\[[0-9;?<>=!]*[A-Za-z@`]/g, "")
    .replace(/\x1b[()*+][A-Za-z0-9]/g, "")
    .replace(/\x1b[=>78DEMNOc]/g, "")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
  return s
    .split("\n")
    .map((line) => {
      const parts = line.split("\r").filter((p) => p.length);
      return (parts.at(-1) ?? "").trimEnd();
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
}
