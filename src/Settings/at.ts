// Where Settings opens: its places, and the pages inside Local models.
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
  | "phone"
  | "sharing"
  | "maps"
  | "language"
  | "theme"
  | "updates";
export type Local = "" | "ollama" | "strata" | "basalt" | "other" | "network" | "games";
/** Where the window opens: a place, and inside Local models one of its pages. */
export interface SettingsAt {
  place: Place;
  local?: Local;
}
