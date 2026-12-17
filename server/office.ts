// Rooms for a project's office (shared/office.ts), suggested by a model: it's shown the project's name, its folders'
// names and its chats' titles, and says which departments this very project has, or that it needs none. Nothing is
// kept here: the person sees the suggestion in the office's settings and saves it, or doesn't.
import fs from "node:fs";
import path from "node:path";
import { askModel, findModel } from "./ai";
import { readChat } from "./store";
import { officeOf, ROOM_COLOURS, ROOM_KINDS, type OfficeRoom } from "../shared/office";
import type { Project } from "../shared/projects";

const SYSTEM = `You divide a project's office into departments. The project's chats are its employees; each sits in the room its work belongs to. You are shown the project's name, its folders and the titles of its chats.

Name departments after what THIS project is made of, as the people working on it would call its parts. Never add a department because companies usually have one: each must be borne out by the folders or by several chats. A small project, or one whose chats are all about the same thing, needs no departments: answer with an empty list. Otherwise 2 to 6, none overlapping.

Answer with JSON only, no code fence, no words before or after it, exactly this form:
{"rooms":[{"name":"Checkout","kind":"code","colour":"green","words":["checkout","cart","payment"]}]}
"name": one or two short words, at most 16 characters, in the language of the chats' titles. "kind": what the room looks like, the nearest of: ${ROOM_KINDS.join(", ")}. "colour": a different one for each, of: ${ROOM_COLOURS.join(", ")}. "words": 6 to 15 lowercase words that titles of chats for this room contain, or are likely to; a word belongs to one room only, and words that could be about anything ("fix", "add", "new") to none.`;

const SKIP = /^(\.|node_modules$|dist$|build$|out$|target$|vendor$|coverage$|__pycache__$|venv$)/;
/** The names of a folder's folders, and of those in them (only names: no file is read). */
function foldersIn(root: string): string[] {
  const dirs = (at: string) => {
    try {
      return fs
        .readdirSync(at, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !SKIP.test(e.name))
        .map((e) => e.name);
    } catch {
      return [];
    }
  };
  return dirs(root)
    .slice(0, 30)
    .flatMap((d) => [
      d,
      ...dirs(path.join(root, d))
        .slice(0, 12)
        .map((x) => `${d}/${x}`),
    ])
    .slice(0, 120);
}

/** The rooms in a model's answer, or null when there's no such answer in it. */
export function roomsIn(answer: string): OfficeRoom[] | null {
  const from = answer.indexOf("{"),
    to = answer.lastIndexOf("}");
  try {
    const b = JSON.parse(answer.slice(from, to + 1));
    return from >= 0 && Array.isArray(b?.rooms) ? officeOf(b).rooms : null;
  } catch {
    return null;
  }
}

/** POST /api/projects/:id/office/suggest {model} → {rooms}. */
export async function suggestRooms(
  p: Project,
  model: string,
): Promise<{ rooms: OfficeRoom[] } | { error: string; status: number }> {
  const found = findModel(model);
  if (!found)
    return { status: 400, error: "Pick a model first: the one the project's chats start with suggests the rooms." };
  const titles = p.chats
    .slice(0, 80)
    .map((id) => readChat(id)?.title?.replace(/\s+/g, " ").slice(0, 100))
    .filter(Boolean);
  const answer = await askModel({
    ...found,
    signal: AbortSignal.timeout(150_000),
    tools: [],
    onText: () => {},
    onThinking: () => {},
    messages: [
      { role: "system", content: SYSTEM },
      {
        role: "user",
        content: `The project: ${p.name}\n\nIts folders:\n${foldersIn(p.folder).join("\n") || "(none)"}\n\nIts chats:\n${titles.map((x) => `- ${x}`).join("\n") || "(none yet)"}`,
      },
    ],
  });
  const rooms = roomsIn(answer.text);
  return rooms
    ? { rooms }
    : { status: 502, error: "The model's answer wasn't a list of rooms. Try again, or pick another model." };
}
