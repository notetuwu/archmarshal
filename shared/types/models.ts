// What the page is told of the models and the apps.
import type { Manifest } from "../protocol";
import type { ModelPlace } from "../network";
import type { AppEntry, Source } from "./settings";
export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
  providerId: string;
  /** Runs on this computer. */
  local: boolean;
  /** Where it runs (shared/network.ts): this computer, another computer of the person's, or online. */
  place: ModelPlace;
  /** Says it can call tools (Ollama tells; unknown elsewhere). */
  tools?: boolean;
  /** Says it can look at pictures (Ollama tells; unknown elsewhere). */
  vision?: boolean;
  /** How its thinking can be set: to a level (Strata's), or only on and off (Ollama's that think). Unset: it can't be. */
  thinking?: "levels" | "onoff";
  /** It can drive code mode (the Claude Code harness is on this computer and can be pointed at this model). */
  code?: boolean;
  /** A Strata model: the one it serves now (`running`), or one that's installed and isn't running (`starts`: picking
   *  it starts Strata with it, in place of the one that runs). */
  running?: boolean;
  starts?: boolean;
}
export interface ModelList {
  models: ModelInfo[];
  sources: Source[];
}

/** An app as the page lists it: one that was added (by its address), or one that's part of the portal (mail). */
export interface AppInfo {
  /** The manifest's id; for an added app that doesn't answer, its address stands in. */
  id: string;
  name: string;
  description: string;
  icon: string;
  /** "" for one that's part of the portal. */
  url: string;
  builtIn: boolean;
  enabled: boolean;
  /** It answers with a manifest. `problem` says why not ("not running", "doesn't speak the app protocol"). */
  running: boolean;
  problem: string;
  version: string;
  /** Where the page embeds it (through the portal); "" for an app with no page of its own, only tools. */
  frameUrl: string;
  /** The address its server is reached at through the portal (for downloads from a card); "" for a built-in one. */
  proxy: string;
  tools: { name: string; description: string; hidden: boolean }[];
  wants: Manifest["wants"];
  examples: string[];
  /** It can restart itself when asked (the Restart button). */
  restart: boolean;
  grants: AppEntry["grants"];
  /** How the app says it was started (its manifest), to suggest as the way to start it. */
  launch?: { cwd: string; command: string };
  /** A newer version in the drive it came from (server/src/apps/drive_apps), and how installing it goes. */
  update?: { version: string; job?: AppJob };
}

/** Installing an app out of a drive, step by step. */
export interface AppJob {
  step: "download" | "unpack" | "start";
  percent: number;
  version: string;
  done: boolean;
  error?: string;
}
/** GET /api/apps/drive: an app kept in a drive (docs/apps.md, "An app in a drive"). */
export interface DriveApp {
  id: string;
  name: string;
  version: string;
  description: string;
  icon: string;
  url: string;
  start: string;
  size: number;
  sha256: string;
  drive: string;
  rel: string;
  driveName: string;
  shared: boolean;
  /** The version installed from a drive (null: none), whether this one is newer, and whether it's in the list of apps
   *  without having come from one. */
  installed: string | null;
  newer: boolean;
  added: boolean;
  job: AppJob | null;
}
