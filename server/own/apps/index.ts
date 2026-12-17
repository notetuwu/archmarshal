// Archmarshal's own tools: its apps (server/apps/). Seeing them (added and running, what each offers, the catalog),
// starting, stopping and restarting one, adding one (from the catalog, or by its address) and removing one, as far as
// Settings → Apps does each by hand, and through the same functions: an app is started the way the launcher starts it
// (apps/launch.ts: hidden, in the background, never in a window), installed the way the catalog's Install button does.
//
// Never offered: what an app may use (its grants: models, Gmail, Drive, Google Cloud). That is the person's, in
// Settings → Apps; a newly added app gets none of it. Stopping ends the one program that answers at the app's address,
// by its process id, never by its name.
import type { Kind, OwnTool } from "../tools";
import { list } from "./list";
import { start, stop, restart } from "./running";
import { add, remove } from "./add";

export const appTools: OwnTool[] = [list, start, stop, restart, add, remove];

export function appsGuide(_kind: Kind): string {
  return "Its apps: see them, what they offer and how they're started (apps_list); start, stop or restart one (app_start, app_stop, app_restart); add one from the catalog or by its address (app_add); remove one (app_remove). What an app may use (models, Gmail, Drive) is only the user's to change, in Settings → Apps.";
}
export { system } from "./programs";
