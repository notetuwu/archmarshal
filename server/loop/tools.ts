// What the builder's tools call (loop_note, loop_item, loop_done, the browser's pictures, the list as it reads it).
import fs from "node:fs";
import path from "node:path";
import { cutTo, dirOf, type Entry } from "./base";
import { entryOf, save } from "./state";

// ---- What the builder's tools call (server/code/mcp/, server/code/browser/) ------------------------------------------

/** The builder noted an assumption or a question (loop_note). */
export function loopNote(chatId: string, kind: "assumption" | "question", text: string): void {
  const e = entryOf(chatId),
    said = cutTo(String(text || ""), 600);
  if (!e || !said) return;
  const list = kind === "question" ? e.loop.questions : e.loop.assumptions;
  if (list.includes(said)) return;
  list.push(said);
  list.splice(0, Math.max(0, list.length - 60));
  save(e);
}

/** The builder's own view of an item (loop_item): kept as evidence with by:"builder"; never makes it "done". Returns the item's text, or null if there's no such item. */
export function loopItem(chatId: string, id: string, done: boolean, evidence: string): string | null {
  const e = entryOf(chatId),
    item = e?.loop.items.find((i) => i.id === String(id || "").trim());
  if (!e || !item) return null;
  // (What the person ticked or dropped, and what a check or the judge found met, stands as it is.)
  if (item.state === "open") {
    item.evidence =
      cutTo(String(evidence || ""), 400) ||
      (done ? "The builder says it's met." : "The builder says it isn't met yet.");
    item.by = "builder";
  }
  if (done) e.mine.claims[item.id] = true;
  else delete e.mine.claims[item.id];
  save(e);
  return item.text;
}

/** The builder says it's through (loop_done): the judge looks after this turn. */
export function loopSaysDone(chatId: string, summary: string): void {
  const e = entryOf(chatId);
  if (!e) return;
  e.mine.saidDone = cutTo(String(summary || ""), 600) || "It says everything is met.";
  save(e);
}

/** A screenshot was taken in this chat's browser (browser_screenshot): kept for the round; returns the name it's served under. */
export function loopShot(chatId: string, png: Buffer, of: string): string {
  const e = entryOf(chatId),
    r = e?.loop.rounds.at(-1),
    open = r && !r.endedAt ? r : null;
  const dir = path.join(dirOf(chatId), "shots");
  fs.mkdirSync(dir, { recursive: true });
  // (A chat without a loop may look at pages too: its pictures are kept the same way, by when they were taken.)
  let name = `s${Date.now()}.png`;
  if (open) {
    const had = (open.shots ||= []);
    for (let k = had.length + 1; ; k++) {
      name = `r${open.n}-${k}.png`;
      if (!had.some((s) => s.name === name)) break;
    }
  }
  fs.writeFileSync(path.join(dir, name), png);
  if (e && open) {
    open.shots!.push({ name, of: cutTo(String(of || "the page"), 160) });
    // (A round keeps its last 24: a builder that takes a picture after every click doesn't fill the disk.)
    for (const old of open.shots!.splice(0, Math.max(0, open.shots!.length - 24)))
      fs.rm(path.join(dir, old.name), () => {});
    save(e);
  }
  return name;
}

/** One line per item, as the builder reads the list. */
export function listText(e: Entry): string {
  const lines = e.loop.items
    .filter((i) => i.state !== "dropped")
    .map((i) => {
      if (i.state === "done") return `[x] ${i.id}: ${i.text}`;
      const claimed = e.mine.claims[i.id];
      const more =
        i.by === "builder" || !i.evidence
          ? claimed
            ? " (you say it's met: not confirmed yet)"
            : ""
          : ` (${i.by === "check" ? "check" : i.by === "person" ? "the person" : "judge"}: ${cutTo(i.evidence, 220)})`;
      return `[ ] ${i.id}: ${i.text}${more}`;
    });
  const dropped = e.loop.items.filter((i) => i.state === "dropped").map((i) => i.id);
  return [
    ...lines,
    ...(dropped.length ? [`(No longer wanted, taken off by the person: ${dropped.join(", ")}.)`] : []),
  ].join("\n");
}

/** The checklist as the builder is shown it (for the tools' descriptions/results), or "" when the chat has no loop. */
export function loopListText(chatId: string): string {
  const e = entryOf(chatId);
  return e ? listText(e) : "";
}
