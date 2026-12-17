// Archmarshal's own tools, first group: its projects (shared/projects.ts). Seeing them and where a new one would go,
// making one on a new or an existing folder, renaming one, listing a project's chats. Deleting one isn't offered to a
// model. Where a new folder may be made is checked in where.ts, before the person is asked and again before it's made.
import fs from "node:fs";
import path from "node:path";
import type { Project } from "../../shared/projects";
import { places } from "../code/workspace";
import { makeProject, projectList, renameProject } from "../projects";
import { projectsChanged, runStates } from "../runs";
import { DATA, readChat } from "../store";
import type { OwnContext, OwnResult, OwnTool, Proposal } from "./tools";
import { naturalPlaces, placeOf, Refused } from "./where";

const str = (description: string) => ({ type: "string", description });
const text = (v: unknown, max = 200) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u001f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";
const madeOf = (p: Project) => ({ kind: "project" as const, id: p.id, name: p.name, folder: p.folder });
const known = () =>
  projectList().map((p) => ({
    id: p.id,
    name: p.name,
    folder: p.folder,
    ...(p.folders?.length ? { folders: p.folders } : {}),
  }));

/** The project a model means: its id, its name, or its folder. */
function pick(said: unknown): Project {
  const q = text(said, 500),
    all = projectList();
  if (!q) throw new Refused("Say which project: its name or id (projects_list).");
  const low = q.toLowerCase(),
    asPath = path.isAbsolute(q) ? path.resolve(q).toLowerCase() : "";
  const hit =
    all.find((p) => p.id === q) ||
    all.find((p) => p.name.toLowerCase() === low) ||
    (asPath ? all.find((p) => p.folder.toLowerCase() === asPath) : undefined) ||
    all.filter((p) => p.name.toLowerCase().includes(low)).find((_, i, l) => l.length === 1);
  if (!hit) throw new Refused(`There is no project "${q.slice(0, 80)}". projects_list shows the ones there are.`);
  return hit;
}

/** What it says when it changed something, and the left bar is told. */
function changed(ctx: OwnContext, doing: string) {
  try {
    projectsChanged(ctx.chatId, doing);
  } catch {
    /* the list is read again later anyway */
  }
}

const list: OwnTool = {
  name: "projects_list",
  label: ["Look at the projects", "Looking at the projects", "Looked at the projects"],
  kinds: ["chat", "code", "talk"],
  risk: "reads",
  description:
    "The user's projects in Archmarshal (a project is a folder with chats that work in it): each one's name, folder and number of chats; then the places where a new project would naturally go, the folders the existing projects sit in first (that is what the user means by \"my code folder\" or the like), then the usual places of the folder picker.",
  parameters: { type: "object", properties: {} },
  run: async () => {
    const all = projectList();
    const lines = all.map(
      (p) =>
        `- "${p.name}" (id ${p.id}): ${p.folder}${p.folders?.length ? ` (also ${p.folders.map((f) => f.path).join(", ")})` : ""}, ${p.chats.length} chat${p.chats.length === 1 ? "" : "s"}`,
    );
    let picker: { path: string; name: string; kind: string }[] = [];
    try {
      picker = places();
    } catch {
      /* none */
    }
    const where = naturalPlaces(known(), picker)
      .slice(0, 10)
      .map((w) => `- ${w.path} (${w.why})`);
    return {
      text: `${lines.length ? `Projects:\n${lines.join("\n")}` : "No projects yet."}\n\nWhere a new one would naturally go:\n${where.join("\n") || "(nowhere known: ask the user for a folder)"}`,
    };
  },
};

const make: OwnTool = {
  name: "project_make",
  label: ["Make a project", "Making a project", "Made a project"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.name) || text(a.folder_name) || path.basename(text(a.folder, 500)),
  description:
    'Makes a project in Archmarshal: on a folder that exists, or on a new, empty folder it makes (in a parent folder, or at a full path). The user is asked first, with the exact folder and name; nothing is deleted or overwritten. A folder that already is a project answers with that project. Use projects_list first to find where the user\'s projects sit when they speak of "my code folder". Afterwards say what was made; the chat shows a card that opens the project.',
  parameters: {
    type: "object",
    properties: {
      name: str("The project's name, as the user will see it in the left bar. Left out: the folder's name."),
      folder: str(
        "The folder's full path (C:\\Users\\…\\code\\invoices): one that exists, or a new one to make (its parent must exist). Or give parent instead.",
      ),
      parent: str(
        "The full path of the folder to make the new folder in (often where the user's projects sit, from projects_list).",
      ),
      folder_name: str("With parent: the new folder's name. Left out: the project's name."),
    },
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const name = text(a.name, 80),
      where = { folder: a.folder, parent: a.parent, name: text(a.folder_name, 120) || name };
    const place = placeOf(where, { projects: known(), data: DATA });
    if (place.project) {
      const p = projectList().find((x) => x.id === place.project!.id)!;
      return {
        text: `${p.folder} already is the project "${p.name}" (id ${p.id}): nothing was made. The chat shows a card that opens it.`,
        made: madeOf(p),
      };
    }
    const named = name || path.basename(place.folder);
    return {
      ask: place.exists
        ? `Make a project "${named}" on the folder ${place.folder}?`
        : `Make the folder ${place.folder} and a project "${named}" on it?`,
      go: async () => {
        // (Checked again: things may have changed while the user was asked.)
        const now = placeOf(where, { projects: known(), data: DATA });
        if (now.project) {
          const p = projectList().find((x) => x.id === now.project!.id)!;
          return { text: `${p.folder} became the project "${p.name}" meanwhile: nothing was made.`, made: madeOf(p) };
        }
        if (now.folder.toLowerCase() !== place.folder.toLowerCase())
          throw new Refused("The folder isn't the one the user was asked about any more: nothing was made. Ask again.");
        if (!now.exists) {
          try {
            fs.mkdirSync(now.folder);
          } catch (e: any) {
            throw new Refused(
              e?.code === "EEXIST"
                ? `Something named ${path.basename(now.folder)} appeared there meanwhile: nothing was made. Ask the user again.`
                : `The folder couldn't be made (${e?.code || e?.message || e}): nothing was made.`,
            );
          }
        } else if (!place.exists)
          throw new Refused(`${now.folder} appeared meanwhile: nothing was made. Ask the user again.`);
        const p = makeProject(now.folder, named);
        changed(ctx, `Made the project ${p.name}`);
        return {
          text: `Made ${now.exists ? "" : `the folder ${p.folder} (empty) and `}the project "${p.name}" (id ${p.id}) on ${now.exists ? `the folder ${p.folder}` : "it"}. It's in the left bar under Projects, and the chat shows a card that opens it: tell the user in a sentence, and don't go there for them.`,
          made: madeOf(p),
        };
      },
    };
  },
};

const rename: OwnTool = {
  name: "project_rename",
  label: ["Rename a project", "Renaming a project", "Renamed a project"],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  about: (a) => text(a.name),
  description: "Gives a project a new name (its folder stays as it is). The user is asked first.",
  parameters: {
    type: "object",
    properties: { project: str("The project's name, id or folder."), name: str("Its new name.") },
    required: ["project", "name"],
  },
  run: async (a, ctx) => {
    const p = pick(a.project),
      name = text(a.name, 80);
    if (!name) throw new Refused("Say the new name (name).");
    if (name === p.name) return { text: `The project is called "${name}" already.` };
    return {
      ask: `Rename the project "${p.name}" to "${name}"?`,
      go: async () => {
        const now = renameProject(p.id, name);
        changed(ctx, `Renamed the project ${now.name}`);
        return { text: `The project "${p.name}" is called "${now.name}" now.`, made: madeOf(now) };
      },
    };
  },
};

const chats: OwnTool = {
  name: "project_chats",
  label: ["Look at a project's chats", "Looking at a project's chats", "Looked at a project's chats"],
  kinds: ["chat", "code", "talk"],
  risk: "reads",
  about: (a) => text(a.project),
  description:
    "A project's chats: each one's title, whether it is working, waiting for the user or idle, and when it last did something.",
  parameters: {
    type: "object",
    properties: { project: str("The project's name, id or folder.") },
    required: ["project"],
  },
  run: async (a) => {
    const p = pick(a.project),
      runs = new Map(runStates().map((r) => [r.chatId, r]));
    const rows = p.chats
      .map((id) => readChat(id))
      .filter((c) => !!c && c.project === p.id)
      .slice(0, 40)
      .map((c) => {
        const r = runs.get(c!.id),
          state = r && r.state !== "idle" ? `${r.state}${r.doing ? ` (${r.doing})` : ""}` : "idle";
        return `- "${c!.title}" (id ${c!.id}): ${state}, last active ${new Date(c!.updatedAt).toISOString().slice(0, 16).replace("T", " ")}`;
      });
    return {
      text: `The project "${p.name}" (${p.folder}) has ${p.chats.length} chat${p.chats.length === 1 ? "" : "s"}${rows.length ? `:\n${rows.join("\n")}` : "."}`,
    };
  },
};

export const projectTools: OwnTool[] = [list, make, rename, chats];
