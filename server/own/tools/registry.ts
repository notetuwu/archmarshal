// Every one of Archmarshal's own tools, and calling one for a chat: asked first when it changes something (in the
// chat, in code mode's step, or aloud by the conductor, confirmed with change_confirm).
import { readChat } from "../../store";
import { Refused as OwnRefused } from "../where";
import { projectTools } from "../projects";
import { chatTools } from "../chats";
import { gitTools } from "../git";
import { modelTools } from "../models";
import { settingTools } from "../settings";
import { appTools } from "../apps";
import { terminalTools } from "../terminals";
import { webSearchTools } from "../websearch";
import { skillTools } from "../skills";
import { camera, screenTools } from "../screen";
import type { OwnTool, Kind, OwnContext, OwnResult } from "./types";

// ---- The conductor's way of asking: proposed, asked aloud, confirmed in the person's next message ------------------

const proposed = new Map<
  string,
  {
    tool: string;
    args: Record<string, unknown>;
    ask: string;
    at: number;
    /** A tool outside the registry (askFirst). */ run?: OwnTool["run"];
  }
>();
export const aloud = (ask: string) =>
  `Not done yet: this needs the user's OK. Ask them aloud, in one short question: "${ask}" Only after they answered in their own message, call change_confirm (allow true for yes, false for no).`;

const confirm: OwnTool = {
  name: "change_confirm",
  label: ["Pass on the user's answer", "Passing on the user's answer", "Passed on the user's answer"],
  kinds: ["talk"],
  risk: "reads",
  saying: (a) => (a.allow === true || a.allow === "true" ? "All right, doing it now" : "All right, I'll leave it"),
  description:
    'Carries out the change you last asked the user about (a tool answered "Not done yet: this needs the user\'s OK"), or drops it. Only with what the user said in their own latest message: never on your own, never in a turn that is news from a task.',
  parameters: {
    type: "object",
    properties: { allow: { type: "boolean", description: "true: the user said yes. false: they said no." } },
    required: ["allow"],
  },
  run: async (a, ctx) => {
    if (!ctx.byPerson)
      throw new OwnRefused(
        "This turn is news from a task, not the user: ask the user, and confirm only with their answer.",
      );
    const p = proposed.get(ctx.chatId);
    if (!p) throw new OwnRefused("Nothing waits for the user's OK.");
    // (Their answer is a message of theirs that came after the question: not the request that led to it.)
    const said = readChat(ctx.chatId)?.messages.findLast((m) => m.role === "user" && !m.from);
    if (!said || (said.at || 0) <= p.at) throw new OwnRefused(`The user hasn't answered yet. ${aloud(p.ask)}`);
    proposed.delete(ctx.chatId);
    if (a.allow !== true && a.allow !== "true") return { text: "Dropped: the user said no, and nothing was done." };
    const again = await (p.run || TOOLS.find((t) => t.name === p.tool)!.run)(p.args, ctx);
    if (!("ask" in again)) return again;
    // (Something changed since they were asked: they're asked about what it would be now.)
    if (again.ask !== p.ask) {
      proposed.set(ctx.chatId, { ...p, ask: again.ask, at: Date.now() });
      throw new OwnRefused(`Things changed since the user was asked. ${aloud(again.ask)}`);
    }
    return again.go();
  },
};

/** Every one of Archmarshal's own tools. */
export const TOOLS: OwnTool[] = [
  ...projectTools,
  ...chatTools,
  ...gitTools,
  ...modelTools,
  ...settingTools,
  ...appTools,
  ...terminalTools,
  ...webSearchTools,
  ...skillTools,
  ...screenTools,
  confirm,
];

/** The tools a kind of chat is given. */
export const ownTools = (kind: Kind) =>
  TOOLS.filter((t) => t.kinds.includes(kind) && (t.name !== "screen_look" || camera.ready()));

/** Calls a tool for a chat, asking the person first when it changes something (see the top). `ask`: how this chat asks
 *  and waits (chat, code); the conductor's way needs none. */
export async function callOwn(
  name: string,
  args: Record<string, unknown>,
  ctx: OwnContext,
  ask?: (question: string) => Promise<boolean>,
): Promise<OwnResult> {
  const tool = ownTools(ctx.kind).find((t) => t.name === name);
  if (!tool) throw new OwnRefused(`There is no tool ${name} here.`);
  if (tool.risk === "reads") {
    const out = await tool.run(args && typeof args === "object" ? args : {}, ctx);
    if ("ask" in out) throw new Error(`${name} is marked as only reading, but wants to change something.`);
    return out;
  }
  return askFirst(name, args, ctx, tool.run, ask);
}

/** The asking above, for a tool that changes something: its `run` checks and answers a Proposal (or an answer, when
 *  there's nothing to ask). Also for tools outside this registry that must be asked the same way (Mail's sending,
 *  server/apps/mail/): in conversation mode change_confirm carries their proposal out too. */
export async function askFirst(
  name: string,
  args: Record<string, unknown>,
  ctx: OwnContext,
  run: OwnTool["run"],
  ask?: (question: string) => Promise<boolean>,
): Promise<OwnResult> {
  const out = await run(args && typeof args === "object" ? args : {}, ctx);
  if (!("ask" in out)) return out;
  // (The chat's mode, for the terminals and looking at the screen: they alone say `free`. A code chat's is the
  // harness's own (Edit automatically counts as Auto, Bypass as Bypass; Plan and Keep going never run one unasked). Never
  // in a turn that isn't the person's own. By voice Bypass counts as Auto: words can be misheard.)
  const codeAllow = ctx.kind === "code" ? readChat(ctx.chatId)?.code?.allow : undefined;
  const allow = !ctx.byPerson
    ? undefined
    : ctx.kind === "code"
      ? codeAllow === "edits" || codeAllow === "all"
        ? codeAllow
        : undefined
      : ctx.kind === "talk" && ctx.allow === "all"
        ? "edits"
        : ctx.allow;
  if (out.free && (allow === "all" || (allow === "edits" && out.free === "edits"))) return out.go();
  if (ctx.kind === "talk") {
    proposed.set(ctx.chatId, { tool: name, args, ask: out.ask, at: Date.now(), run });
    return { text: aloud(out.ask) };
  }
  if (!ask)
    throw new OwnRefused(
      "The user can't be asked for their OK here, so this wasn't done. Tell them to ask for it in a chat.",
    );
  if (!(await ask(out.ask)))
    return {
      text: "The user said no: nothing was done. Don't try to get it done another way; ask them what they'd like instead.",
    };
  return out.go();
}

/** What a step of a tool says (code mode's step, the trail's line): null when it isn't one of these. */
export function ownLabel(name: string, args: Record<string, unknown> | undefined, tense: 0 | 1 | 2): string | null {
  const t = TOOLS.find((x) => x.name === name);
  if (!t) return null;
  const about = args && t.about ? t.about(args).replace(/\s+/g, " ").trim().slice(0, 60) : "";
  return `${t.label[tense]}${about ? `: ${about}` : ""}`;
}
