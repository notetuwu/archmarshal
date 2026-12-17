// The shapes of the settings table (SETTINGS) and of what no model is offered (NEVER).
export type SettingWhere =
  /** settings.json (server/store/), by `path` into Settings. */
  | "server"
  /** a route of Archmarshal's own server (voice, reading aloud, suggestions in the editor, language servers, updates). */
  | "route"
  /** the browser's localStorage: the page reports it with each turn and sets it when the chat's turn says so. */
  | "browser";
export type SettingKind = "bool" | "choice" | "number" | "text" | "model" | "installed" | "info";

export interface SettingDef {
  id: string;
  /** In the person's words, as Settings shows it. */
  title: string;
  /** Where in Settings it is ("Chat", "Local models → Strata"). */
  place: string;
  /** The entry of Settings' search (INDEX in src/Settings/) it belongs under. */
  index: string;
  where: SettingWhere;
  /** For "server": the path into Settings ("ai.strataCtx"). */
  path?: string;
  kind: SettingKind;
  /** For "choice": [value, its word in Settings]. */
  choices?: [string | number, string][];
  /** For "number": the least and most, and the unit it's said in. */
  min?: number;
  max?: number;
  unit?: string;
  /** For "text": the most characters. */
  most?: number;
  /** "changes the computer": a download, or something that starts or stops a program (download_part). */
  risk: "changes Archmarshal" | "changes the computer";
  /** Only to read (nothing to set: what's there, or a check). */
  readOnly?: true;
  /** What it does, in a sentence, for the model. */
  about: string;
  /** For a setting with several things of its kind (language servers): what `item` names. */
  item?: string;
}

/** What no model is offered, in any mode: read or changed. `words` are what a request for it sounds like. */
export interface NeverDef {
  id: string;
  title: string;
  /** Its entry in Settings' search, when it has one. */ index?: string;
  place: string;
  why: string;
  words: string[];
}
