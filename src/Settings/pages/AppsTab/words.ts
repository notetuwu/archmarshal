// Settings → Apps, the words and shapes its parts share: what an app may be given, why one isn't there, what the
// server answers of an address checked and of the apps it knows where to get.
import type { Manifest } from "../../../../shared/protocol";

export const WANTS: Record<"models" | "gmail" | "drive" | "cloud", { label: string; what: string }> = {
  cloud: { label: "apps.wants.cloud", what: "apps.wants.cloudHint" },
  drive: { label: "apps.wants.drive", what: "apps.wants.driveHint" },
  models: { label: "apps.wants.models", what: "apps.wants.modelsHint" },
  gmail: { label: "apps.wants.gmail", what: "apps.wants.gmailHint" },
};
/** Why an app isn't there, as the server says it (server/apps), as keys; any other is shown as it comes. */
export const PROBLEMS: Record<string, string> = Object.fromEntries(
  (
    [
      ["apps.problem.off", "switched off"],
      ["apps.problem.notRunning", "not running at this address"],
      [
        "apps.problem.protocol",
        "running, but it doesn't speak the app protocol (an older version? update or restart it)",
      ],
      ["apps.problem.noGmail", "no Gmail account connected (Settings → Accounts)"],
      ["apps.problem.noSearch", "web search isn't set up (Settings → Web search)"],
    ] as const
  ).map(([key, said]) => [said, key]),
);
export interface Check {
  url: string;
  manifest: Manifest | null;
  problem: string;
  local: boolean;
}

/** An app the portal knows where to get (server/apps/catalog.ts). */
export interface Known {
  id: string;
  name: string;
  description: string;
  icon: string;
  repo: string;
  url: string;
  dir: string;
  installed: boolean;
  added: boolean;
  job: { action: "install" | "update"; step: string; log: string[]; done: boolean; error?: string } | null;
}
/** An address on this computer: only an app there can be started by the portal. */
export const LOCAL_ADDRESS = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;
