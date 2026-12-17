// Starting, stopping and restarting an app (app_start, app_stop, app_restart), each asked first.
import { startApp } from "../../apps/launch";
import { restartApp } from "../../apps/registry";
import { readSettings } from "../../store";
import type { OwnResult, OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { text, str, pick, builtIn, how } from "./helpers";
import { programAt, endAt } from "./programs";

export const start: OwnTool = {
  name: "app_start",
  label: ["Start an app", "Starting an app", "Started an app"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.app),
  description:
    "Starts an app that isn't running, the way Archmarshal starts it (its start command, set in Settings → Apps: hidden, in the background), and waits until it answers (an app that builds itself first can take a couple of minutes). The user is asked first, with the command.",
  parameters: {
    type: "object",
    properties: { app: str("The app's name, id or address (apps_list).") },
    required: ["app"],
  },
  run: async (a): Promise<OwnResult | Proposal> => {
    const { app, entry } = await pick(a.app);
    if (app.builtIn || !entry) throw builtIn(app);
    if (!entry.enabled)
      throw new Refused(`${app.name} is switched off in Settings → Apps: the user switches it on there.`);
    if (app.running) return { text: `${app.name} is running already${app.version ? ` (${app.version})` : ""}.` };
    if (!entry.start?.command)
      throw new Refused(
        `How ${app.name} is started isn't set, so Archmarshal can't start it. The user sets that in Settings → Apps (${app.name}'s details, "How it's started"), or starts it the way they usually do.`,
      );
    const was = how(entry.start);
    return {
      ask: `Start ${app.name}? Archmarshal runs ${was}, hidden in the background, and waits until it answers at ${app.url}.`,
      go: async () => {
        const now = readSettings().apps.find((e) => e.url === entry.url);
        if (!now?.start || how(now.start) !== was)
          throw new Refused(`How ${app.name} is started changed since the user was asked: nothing was run. Ask again.`);
        try {
          const r = await startApp(now);
          return {
            text: r.started
              ? `${app.name} is running${r.version ? ` (${r.version})` : ""}: started in the background, no window.`
              : `${app.name} was running already.`,
          };
        } catch (e) {
          throw new Refused(`${app.name} didn't come up: ${(e as Error).message}`);
        }
      },
    };
  },
};

export const stop: OwnTool = {
  name: "app_stop",
  label: ["Stop an app", "Stopping an app", "Stopped an app"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.app),
  description:
    "Stops an app that runs on this computer: ends the one program that answers at its address (by its process id), with what that program started. The user is asked first, with the program. An app on another computer isn't stopped from here.",
  parameters: {
    type: "object",
    properties: { app: str("The app's name, id or address (apps_list).") },
    required: ["app"],
  },
  run: async (a): Promise<OwnResult | Proposal> => {
    const { app, entry } = await pick(a.app);
    if (app.builtIn || !entry) throw builtIn(app);
    const p = await programAt(app);
    if (!p) return { text: `Nothing answers at ${app.url}: ${app.name} isn't running.` };
    return {
      ask: `Stop ${app.name}: end the program ${p.name} (process ${p.pid}) that answers at ${app.url}, with what it started? ${entry.start ? `It can be started again (Archmarshal runs ${how(entry.start)}).` : "Archmarshal can't start it again: how it's started isn't set."}`,
      go: async () => {
        await endAt(app, p);
        return {
          text: `${app.name} is stopped (the program ${p.name}, process ${p.pid}, was ended).${entry.start ? " app_start starts it again." : ""}`,
        };
      },
    };
  },
};

export const restart: OwnTool = {
  name: "app_restart",
  label: ["Restart an app", "Restarting an app", "Restarted an app"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.app),
  description:
    "Restarts a running app: one that can restart itself is asked to (it may build itself first, picking up an update); another is stopped (its program, by process id) and started again the way Archmarshal starts it. The user is asked first.",
  parameters: {
    type: "object",
    properties: { app: str("The app's name, id or address (apps_list).") },
    required: ["app"],
  },
  run: async (a): Promise<Proposal> => {
    const { app, entry } = await pick(a.app);
    if (app.builtIn || !entry) throw builtIn(app);
    if (!app.running) throw new Refused(`${app.name} isn't running: app_start starts it.`);
    if (app.restart) {
      return {
        ask: `Restart ${app.name}? It's asked to end and start again (it may build itself first, which can take a few minutes).`,
        go: async () => {
          try {
            const r = await restartApp(app.url, app.name);
            return {
              text: `${app.name} is running again${r.version ? ` (${r.version})` : ""}${r.rebuilt ? ", built afresh" : ""}.`,
            };
          } catch (e) {
            throw new Refused((e as Error).message);
          }
        },
      };
    }
    if (!entry.start?.command)
      throw new Refused(
        `${app.name} can't restart itself, and how it's started isn't set: the user restarts it the way they usually do, or sets how it's started in Settings → Apps.`,
      );
    const p = await programAt(app);
    if (!p) throw new Refused(`Nothing answers at ${app.url} right now: app_start starts it.`);
    const was = how(entry.start);
    return {
      ask: `Restart ${app.name}: end the program ${p.name} (process ${p.pid}) that answers at ${app.url}, then start it again with ${was}, hidden in the background?`,
      go: async () => {
        await endAt(app, p);
        const now = readSettings().apps.find((e) => e.url === entry.url);
        if (!now?.start || how(now.start) !== was)
          throw new Refused(
            `${app.name} was stopped, but how it's started changed meanwhile, so it wasn't started again. Ask the user.`,
          );
        try {
          const r = await startApp(now);
          return { text: `${app.name} was stopped and is running again${r.version ? ` (${r.version})` : ""}.` };
        } catch (e) {
          throw new Refused(`${app.name} was stopped, but didn't come up again: ${(e as Error).message}`);
        }
      },
    };
  },
};
