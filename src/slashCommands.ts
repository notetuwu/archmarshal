// The message box's slash commands: what one is, and the harness's own for a folder and a model (asked once, kept).
import { api } from "./api";

export interface SlashCommand {
  name: string;
  about: string;
  /** What it takes after its name ("[what to keep]"): then taking it from the list writes the name and waits. */
  hint?: string;
  /** Other names it answers to ("new" for "clear"). */
  also?: string[];
  group: string;
  /** Done here, with what stands after the name. Without it the command is the harness's: sent as the message. */
  run?: (arg: string) => void;
}

export interface HarnessCommand {
  name: string;
  about: string;
  hint?: string;
  own?: true;
}
const kept = new Map<string, Promise<HarnessCommand[]>>();
/** The harness's commands for a chat in this folder with this model (asked once, the server keeps them a while). */
export const harnessCommands = (folder: string, model: string) => {
  const key = `${folder}\n${model}`;
  if (!kept.has(key))
    kept.set(
      key,
      api<{ commands: HarnessCommand[] }>(
        `/api/code/commands?folder=${encodeURIComponent(folder)}&model=${encodeURIComponent(model)}`,
      ).then(
        (r) => r.commands || [],
        () => {
          kept.delete(key);
          return [];
        },
      ),
    );
  return kept.get(key)!;
};
