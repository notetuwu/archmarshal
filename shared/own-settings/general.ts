// The general settings a chat may read and change: language, start page and updates.
import { LANGUAGES } from "../languages";
import type { SettingDef } from "./types";

export const GENERAL: SettingDef[] = [
  // ---- General, look, about ----
  {
    id: "app.language",
    title: "Language",
    place: "Language",
    index: "Language",
    where: "browser",
    kind: "choice",
    choices: LANGUAGES.map((l): [string, string] => [l.code, l.name]),
    risk: "changes Archmarshal",
    about:
      "The language Archmarshal's page shows its words, dates and numbers in, in this browser. It doesn't change what a chat answers in (that follows what the user writes).",
  },
  {
    id: "start",
    title: "When it opens, show",
    place: "Start page",
    index: "When it opens, show",
    where: "server",
    path: "start",
    kind: "text",
    most: 200,
    risk: "changes Archmarshal",
    about:
      'What shows when Archmarshal is opened on its bare address: "new" (a new chat), "last" (where this browser left off), "project <name or id>" or "app <id>".',
  },
];

export const UPDATES: SettingDef[] = [
  {
    id: "updates",
    title: "Updates",
    place: "Updates",
    index: "Updates",
    where: "route",
    kind: "info",
    readOnly: true,
    risk: "changes Archmarshal",
    about:
      "The version that runs and whether there is a newer one (looked for on GitHub when read). Installing one is the person's: Settings → Updates.",
  },
  {
    id: "updates.auto",
    title: "Check automatically",
    place: "Updates",
    index: "Updates",
    where: "route",
    kind: "bool",
    risk: "changes Archmarshal",
    about:
      "The installed app looks for a newer version by itself every hour (a copy run from its folder doesn't update itself).",
  },
];
