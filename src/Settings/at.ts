// Where Settings opens: its places, and the pages inside Local models.
import { aiOn } from "../side";

export type Place =
  | "local"
  | "cloud"
  | "usage"
  | "chat"
  | "voice"
  | "talk"
  | "search"
  | "apps"
  | "skills"
  | "accounts"
  | "editor"
  | "keys"
  | "lsp"
  | "start"
  | "parts"
  | "phone"
  | "sharing"
  | "maps"
  | "language"
  | "theme"
  | "updates";
/** The places there are only with AI (Settings → Features). */
const AI_PLACES: Place[] = ["local", "cloud", "usage", "chat", "voice", "talk", "search", "skills", "editor", "lsp"];
export const placeShown = (p: Place) => aiOn() || !AI_PLACES.includes(p);
export type Local = "" | "ollama" | "strata" | "basalt" | "other" | "network" | "games";
/** Where the window opens: a place, and inside Local models one of its pages. */
export interface SettingsAt {
  place: Place;
  local?: Local;
}
