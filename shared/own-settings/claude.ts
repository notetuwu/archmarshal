// The setting of Claude Code a chat may read and change (Settings → Online models → Claude Code).
import type { SettingDef } from "./types";

export const CLAUDE: SettingDef[] = [
  {
    id: "claude.context",
    title: "Claude's context size",
    place: "Online models → Claude Code",
    index: "Claude's context size",
    where: "server",
    path: "ai.claudeWindow",
    kind: "choice",
    choices: [
      [0, "Automatic"],
      [200000, "200k"],
      [400000, "400k"],
      [1000000, "1M"],
    ],
    risk: "changes Archmarshal",
    about:
      "How full a code chat with Claude gets before Claude Code sums it up (Automatic: as Claude Code has it for the model). More remembers more and uses more of the plan. Counts from the next message.",
  },
];
