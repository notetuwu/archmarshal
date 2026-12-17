// Archmarshal's own tools as a built-in app (a plain chat in agent mode, the conductor) and as the MCP server lists
// them to a code chat.
import type { LiveApp, LiveTool } from "../../apps/app";
import { noteMade } from "../ask";
import { Refused as OwnRefused } from "../where";
import { turnByPerson } from "../../runs";
import type { ChatAllow, OwnContext } from "./types";
import { ownTools, callOwn } from "./registry";
import { ownGuide } from "./guide";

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
