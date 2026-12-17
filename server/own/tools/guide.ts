// For a plain chat's and the conductor's system prompt: when to use Archmarshal's own tools.
import { chatsGuide } from "../chats";
import { gitGuide } from "../git";
import { appsGuide } from "../apps";
import { terminalsGuide } from "../terminals";
import { webSearchGuide } from "../websearch";
import { skillsGuide } from "../skills";
import { screenGuide } from "../screen";
import type { Kind } from "./types";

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
