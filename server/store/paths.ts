// Where Archmarshal keeps its files: data/ next to the project (git-ignored), or PORTAL_DATA when it's set.
import path from "node:path";

export const DATA = path.resolve(process.env.PORTAL_DATA || path.join(process.cwd(), "data"));
export const SETTINGS_FILE = path.join(DATA, "settings.json");
export const CHATS = path.join(DATA, "chats");
/** A chat's file, or null when the id isn't one (so no path can be made of it). */
export const chatFile = (id: string) => (/^[\w-]{6,40}$/.test(id) ? path.join(CHATS, `${id}.json`) : null);
