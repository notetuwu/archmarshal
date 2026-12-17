// Looking at the project's page with the builder's browser: before the first round (what was so already), after each
// round (does it load, its console, what's measurably wrong), and what the builder did in its browser.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { LoopCheck, LoopRound } from "../../shared/loop";
import { closeBrowser, pageCheck } from "../code/browser";
import { readChat } from "../store";
import { cutTo, Stopped, type Entry } from "./base";
import { pagesOf, withPage } from "./pages";
import { doing, placeOf, save } from "./state";
import { loopShot } from "./tools";

const opens = (chatId: string, url: string) =>
  Promise.race([
    pageCheck(chatId, url),
    new Promise<never>((_, fail) => setTimeout(() => fail(new Error("It didn't load in 90 seconds")), 90_000).unref()),
  ]).catch((err: Error) => ({
    ok: false,
    title: "",
    status: 0,
    errors: [String(err?.message || err)],
    png: undefined,
    look: "",
  }));
/** What's measurably wrong with a page's looks, one finding a line; a finding without its numbers (what it is, however
 *  many), and its first number (how many, how much). */
const wrongIn = (look: string | undefined) =>
  (/Measurably wrong:\n([\s\S]*)$/.exec(look || "")?.[1] || "")
    .split("\n")
    .map((l) => l.replace(/^- /, "").trim())
    .filter(Boolean);
const kindOf = (finding: string) =>
  finding
    .replace(/\d+(\.\d+)?/g, "#")
    .replace(/“[^”]*”|"[^"]*"/g, "“…”")
    .slice(0, 200);
const amountOf = (finding: string) => Number(/\d+(\.\d+)?/.exec(finding)?.[0]) || 0;

/** Before the first round: how the project's page is as it stands (its console, what's measurably wrong with its
 *  looks), so that afterwards only what's new or worse counts as the work's. Nothing when it has no page yet. */
export async function lookBefore(e: Entry) {
  const m = e.mine;
  if (m.based) return;
  m.based = true;
  let folder = "",
    pkg: any = null;
  try {
    folder = placeOf(e);
    pkg = JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8"));
  } catch {
    /* no copy (said later), or not a node project */
  }
  if (!folder) return;
  doing(e, "Looking at the project as it is, before the first round");
  try {
    await withPage(folder, pkg, e.ctrl!.signal, async (url) => {
      const res = await opens(e.chatId, url);
      if (!res.ok) return;
      m.before = { errors: res.errors.map((x) => kindOf(String(x))), looks: {} };
      for (const w of wrongIn(res.look))
        m.before.looks[kindOf(w)] = Math.max(m.before.looks[kindOf(w)] || 0, amountOf(w));
    });
  } catch {
    /* it couldn't be looked at: no baseline */
  } finally {
    try {
      closeBrowser(e.chatId);
    } catch {
      /* closed already */
    }
  }
  if (e.ctrl!.signal.aborted) throw new Stopped();
  save(e);
}

/** Looks at the project's page after a round with the builder's browser (server/code/browser/): does it load, what
 *  does its console say, is anything measurably wrong with how it looks; a picture is kept. The page is the one the
 *  project's own start script serves (or its index.html); only when it has neither, the pages the builder opened. What
 *  was already so before the first round (lookBefore) isn't the work's and isn't reported. */
export async function lookAtPages(
  e: Entry,
  r: LoopRound,
  folder: string,
  pkg: any,
  outputs: Record<string, string>,
): Promise<LoopCheck[]> {
  const signal = e.ctrl!.signal,
    checks: LoopCheck[] = [],
    before = e.mine.before;
  const look = async (url: string, name: string) => {
    const res = await opens(e.chatId, url);
    const errors = res.errors.map(String).filter((x) => !before?.errors.includes(kindOf(x)));
    if (res.png?.length)
      loopShot(e.chatId, res.png, `${name} after round ${r.n}${res.title ? ` (“${cutTo(res.title, 60)}”)` : ""}`);
    checks.push({
      name: `page ${name}`,
      ok: res.ok && !errors.length,
      detail: cutTo(
        !res.ok
          ? `It didn't load${res.status ? ` (${res.status})` : ""}${errors.length ? `: ${errors.slice(0, 3).join(" | ")}` : "."}`
          : errors.length
            ? `${errors.length} ${before ? "new " : ""}error${errors.length === 1 ? "" : "s"} in its console: ${errors.slice(0, 4).join(" | ")}`
            : `Loaded${res.title ? `: “${res.title}”` : ""}, nothing ${before ? "new " : ""}in its console.`,
        500,
      ),
    });
    if (!res.ok || !res.look) return;
    // What can be measured of how it looks (nothing wider than the window, no text cut off or too faint). With a look
    // from before the first round: only what's new or worse since, as a check. Without one: observations for the
    // judge, which may have been there before, and never a failure.
    const wrong = wrongIn(res.look),
      fresh = before
        ? wrong.filter((w) => {
            const was = before.looks[kindOf(w)];
            return was === undefined || amountOf(w) > was;
          })
        : [];
    const seen = res.look.split(/Measurably wrong:|Measured and fine:/)[0].trim();
    outputs[`look ${name}`] = [
      seen,
      before
        ? fresh.length
          ? `Measurably wrong, and new since the work started:\n${fresh.map((w) => `- ${w}`).join("\n")}`
          : "Nothing new is measurably wrong with how it looks."
        : wrong.length
          ? `Observations (they may have been there before the work: only count them when the goal is about the look):\n${wrong.map((w) => `- ${w}`).join("\n")}`
          : "Nothing is measurably wrong with how it looks.",
    ]
      .filter(Boolean)
      .join("\n");
    checks.push({
      name: `look ${name}`,
      ok: !fresh.length,
      detail: fresh.length
        ? cutTo(`New since the work started: ${fresh.join(" | ")}`, 500)
        : before || !wrong.length
          ? `Nothing ${before ? "new " : ""}is measurably wrong with how it looks.`
          : cutTo(`Observations, which may have been there before: ${wrong.join(" | ")}`, 500),
    });
  };
  try {
    const own = await withPage(folder, pkg, signal, look);
    if (own.seen || signal.aborted) return checks;
    const up = await pagesOf(e, r);
    for (const u of up) await look(u, u.startsWith("file:") ? decodeURIComponent(u.split("/").at(-1) || u) : u);
    if (!up.length && own.script)
      checks.push({
        name: `page “npm run ${own.script}”`,
        ok: false,
        detail: `“npm run ${own.script}” served no page within 30 seconds.`,
      });
  } finally {
    try {
      closeBrowser(e.chatId);
    } catch {
      /* it was closed already */
    }
  }
  return checks;
}

/** What the builder did in its browser in this round and what the browser's tools answered, step by step: the tools'
 *  own words (a click, what the console said), not the builder's. */
export function browserTrail(e: Entry, r: LoopRound, folder: string): string[] {
  const lines: string[] = [],
    here = pathToFileURL(folder).href.replace(/\/?$/, "/");
  for (const msg of readChat(e.chatId)?.messages || []) {
    if (msg.role !== "assistant" || msg.at < r.startedAt - 1000) continue;
    for (const p of msg.parts || []) {
      if (p.type !== "code" || !/browser_/.test(p.tool) || p.status !== "done") continue;
      const said = (p.output || "")
        .split("\n")
        .filter((l) => l.trim() && !/^\[|^Take a picture|^Measure/.test(l))
        .slice(0, 3)
        .join(" ")
        .split(here)
        .join("");
      lines.push(cutTo(`${p.label}${said ? ` → ${said}` : ""}`, 260));
    }
  }
  return lines.slice(-36);
}
