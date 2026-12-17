// Archmarshal's own tools: what a chat can do to Archmarshal itself (its projects first; chats, settings, apps, models,
// terminals, going to a page and the theme are meant to follow as further groups). One registry, below, from which each
// kind of chat takes what it's given:
//
//   "chat"  a plain chat with the Agent switch on: as a built-in app beside the apps' tools (chat.ts, `ownApp`);
//   "code"  a chat in code mode: in the MCP server Archmarshal serves the harness (code/mcp.ts, `ownMcpTools`), so the
//           model sees them as mcp__archmarshal__<name>;
//   "talk"  the conversation mode's conductor (talk.ts): as a built-in app beside its task tools (chat.ts).
//
// A tool says how risky it is. "reads" just runs. One that changes something ("changes Archmarshal", "changes the
// computer") first checks everything and says what exactly it would do (a `Proposal`); the person is then asked, once,
// in the chat, and only their yes makes it happen, in every mode (Bypass too). The one exception: a plain chat's or the
// conversation's terminals and its look at the screen, which its own mode (Ask, Auto, Bypass) can let through unasked (`Proposal.free`):
//
//   chat  the tool's part in the answer is "asking" with the question, and the turn waits for Allow or Deny
//         (RunContext.ask, chat.ts; the answer comes through POST /api/code/approve, see ask.ts);
//   code  the step of the call is "asking", as code mode asks for a command (harness.askStep), without "Always allow";
//   talk  nothing waits: the proposal is kept, the conductor asks aloud, and change_confirm carries it out only in a
//         later turn that is the person speaking (never news of a task), after their message.
//
// To add a group: a file beside this one that exports its OwnTool[] (projects.ts is the example), added to TOOLS.
import type { Made, Picture } from "../../shared/types";
import type { LiveApp, LiveTool } from "../apps/app";
import { readChat } from "../store";
import { noteMade } from "./ask";
import { Refused as OwnRefused } from "./where";
import { projectTools } from "./projects";
import { chatTools, chatsGuide } from "./chats";
import { turnByPerson } from "../runs";
import { gitGuide, gitTools } from "./git";
import { modelTools } from "./models";
import { settingTools } from "./settings";
import { appTools, appsGuide } from "./apps";
import { terminalTools, terminalsGuide } from "./terminals";
import { webSearchTools, webSearchGuide } from "./websearch";
import { skillTools, skillsGuide } from "./skills";
import { camera, screenGuide, screenTools } from "./screen";

export type Kind = "chat" | "code" | "talk";
export type ChatAllow = "ask" | "edits" | "all";
export type Risk = "reads" | "changes Archmarshal" | "changes the computer";
export interface OwnContext {
  chatId: string;
  kind: Kind;
  /** How much a plain chat or the conversation may do in the terminals unasked (Auto, Bypass; unset: nothing). */ allow?: ChatAllow;
  /** The turn is the person's (in conversation mode: not news of a task). */ byPerson: boolean;
  /** The model answering in a plain chat or the conversation (its id), and whether it runs on this computer. */ model?: {
    id: string;
    local: boolean;
  };
  signal?: AbortSignal;
}
export interface OwnResult {
  text: string;
  made?: Made;
  /** Pictures for the model to look at (screen.ts): chat.ts sends them after the answer. */ pictures?: Picture[];
}
/** What a tool that changes something would do: `ask`, the question as the person reads it ("Make the folder C:\…
 *  and a project "invoices" on it?"), and `go`, which does it (checking again first). */
export interface Proposal {
  ask: string;
  go: () => Promise<OwnResult>;
  /** The least mode that does it unasked ("edits": Auto, "all": Bypass). Unset: asked in every mode. */ free?:
    "edits" | "all";
}
export interface OwnTool {
  /** As the model sees it (lowercase, "_"; in code mode after mcp__archmarshal__). */
  name: string;
  /** What a step of it says: before it's allowed, while it runs, once done ("Make a project", "Making a project"…). */
  label: [string, string, string];
  /** What it's about, after the label in a step ("invoices"), from what it was called with. */
  about?: (args: Record<string, unknown>) => string;
  /** What conversation mode says aloud when the conductor calls it without a word first ("Opening Finance."); unset:
   *  the label while it runs ("Looking at the projects."). */
  saying?: (args: Record<string, unknown>) => string;
  description: string;
  /** Its arguments, as a JSON Schema object. */
  parameters: object;
  kinds: Kind[];
  risk: Risk;
  /** A tool that "reads" answers; one that changes something answers a Proposal (or an answer, when there's nothing
   *  to do). Throws OwnRefused with what the model should know when it can't. */
  run: (args: Record<string, unknown>, ctx: OwnContext) => Promise<OwnResult | Proposal>;
}
/** A tool's answer that says it couldn't, and why (the model reads it and goes on). One class with where.ts's, so a
 *  group's file needs nothing of this one but its types. */
export { OwnRefused };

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
const aloud = (ask: string) =>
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
 *  server/apps/mail.ts): in conversation mode change_confirm carries their proposal out too. */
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

/** For a plain chat's and the conductor's system prompt: when to use them. */
export function ownGuide(kind: Kind): string {
  const base =
    "Archmarshal itself: its projects (a folder with chats that work in it). List them and where new ones would go (projects_list), make one on a new or existing folder (project_make), rename one (project_rename), list a project's chats (project_chats). When the user speaks of \"my code folder\" or the like, it's where their projects already sit: look with projects_list first." +
    ` ${chatsGuide(kind)}` +
    ` ${gitGuide(kind)}` +
    " Its models: which there are and what each is doing (models_list), this chat's model (model_switch), the one a new chat starts with (model_default), Strata's model started, stopped or started again with its context and thinking (strata_start, strata_stop, strata_restart), Ollama started (ollama_start)." +
    " Its settings: read them (settings_read), change one (setting_change), download or remove a part such as a language server or a voice (download_part). Keys, sign-ins, accounts, servers' addresses, what apps may use, approvals and what's kept from the model are never yours: settings_read with its name says where in Settings the user does that." +
    ` ${[appsGuide(kind), terminalsGuide(kind), webSearchGuide(kind), skillsGuide(kind), ...(kind === "code" ? [] : [screenGuide()])].join(" ")}`;
  return kind === "talk"
    ? `${base} These you use yourself, without a task. A change (making or renaming a project) is never done at once: the tool answers with the question to ask the user; ask it aloud, and call change_confirm only once they answered in their own message. When something was made, say so and that it's in the left bar; don't open it for them.`
    : `${base} A change is asked of the user in the chat before it's done; after it, say in a sentence what was made and that the card in the chat opens it (don't open it for them).`;
}

/** The tools as a built-in app, for a plain chat in agent mode or the conductor. */
export function ownApp(
  kind: "chat" | "talk",
  byPerson: boolean,
  allow?: ChatAllow,
  model?: OwnContext["model"],
): LiveApp {
  const tools: LiveTool[] = ownTools(kind).map((t) => ({
    name: t.name,
    label: t.label[1],
    description: t.description,
    parameters: t.parameters,
    hidden: false,
    saying: (a) => t.saying?.(a) || t.label[1],
    run: async (args, rc) => {
      try {
        const r = await callOwn(
          t.name,
          args,
          {
            chatId: rc.chat,
            kind,
            byPerson,
            signal: rc.signal,
            ...(allow ? { allow } : {}),
            ...(model ? { model } : {}),
          },
          rc.ask,
        );
        return { text: r.text, ...(r.made ? { made: r.made } : {}), ...(r.pictures ? { pictures: r.pictures } : {}) };
      } catch (e) {
        throw e instanceof OwnRefused ? e : new Error(`That didn't work: ${(e as Error).message}`);
      }
    },
  }));
  return {
    id: "archmarshal",
    name: "Archmarshal",
    description: "Archmarshal itself: its projects",
    icon: "folder",
    guide: ownGuide(kind),
    builtIn: true,
    url: "",
    page: "",
    version: "",
    enabled: true,
    running: true,
    problem: "",
    wants: [],
    restart: false,
    examples: [],
    grants: { models: false, gmail: false, drive: false, cloud: false },
    tools,
  };
}

/** The tools as the MCP server lists them to a code chat. */
export const ownMcpTools = () =>
  ownTools("code").map((t) => ({ name: t.name, description: t.description, inputSchema: t.parameters }));
export const isOwnMcp = (name: string) => ownTools("code").some((t) => t.name === name);
/** A code chat's call (code/mcp.ts): its answer as text; what it made waits for the harness's step (ask.ts). */
/** (`ask` left out: nobody can be asked, as in Keep going; `signal`: the run's end.) */
export async function ownMcpCall(
  chatId: string,
  name: string,
  args: Record<string, unknown>,
  ask?: (question: string) => Promise<boolean>,
  signal?: AbortSignal,
): Promise<string> {
  const r = await callOwn(
    name,
    args,
    { chatId, kind: "code", byPerson: turnByPerson(chatId), ...(signal ? { signal } : {}) },
    ask,
  );
  if (r.made) noteMade(chatId, name, r.made);
  return r.text;
}
