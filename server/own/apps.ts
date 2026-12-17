// Archmarshal's own tools: its apps (server/apps/). Seeing them (added and running, what each offers, the catalog),
// starting, stopping and restarting one, adding one (from the catalog, or by its address) and removing one, as far as
// Settings → Apps does each by hand, and through the same functions: an app is started the way the launcher starts it
// (apps/launch.ts: hidden, in the background, never in a window), installed the way the catalog's Install button does.
//
// Never offered: what an app may use (its grants: models, Gmail, Drive, Google Cloud). That is the person's, in
// Settings → Apps; a newly added app gets none of it. Stopping ends the one program that answers at the app's address,
// by its process id, never by its name.
import { execFile } from "node:child_process";
import type { AppEntry } from "../../shared/types";
import type { LiveApp } from "../apps/app";
import { catalogEntry, catalogInstall, catalogView } from "../apps/catalog";
import { startApp } from "../apps/launch";
import { forget, liveApps, manifestOf, restartApp } from "../apps/registry";
import { dropProxy, proxyPorts } from "../proxy";
import { ports } from "../share";
import { readSettings, writeSettings } from "../store";
import type { Kind, OwnResult, OwnTool, Proposal } from "./tools";
import { Refused } from "./where";

const str = (description: string) => ({ type: "string", description });
const text = (v: unknown, max = 200) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u001f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";
const LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;
const portOf = (url: string) => {
  try {
    const u = new URL(url);
    return Number(u.port) || (u.protocol === "https:" ? 443 : 80);
  } catch {
    return 0;
  }
};
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const WANTS: Record<string, string> = {
  models: "the AI models and keys",
  gmail: "Gmail",
  drive: "Google Drive",
  cloud: "Google Cloud projects",
};
const NO_GRANTS = { models: false, gmail: false, drive: false, cloud: false };

// ---- The programs behind an address (for stopping one) -------------------------------------------------------------

const exec = (file: string, args: string[]) =>
  new Promise<string>((resolve, reject) =>
    execFile(file, args, { timeout: 15_000, windowsHide: true, maxBuffer: 8 << 20 }, (err, out) =>
      err ? reject(err) : resolve(String(out)),
    ),
  );

/** How the programs on this computer are looked at and ended; tests put their own in. */
export const system = {
  /** The processes that listen on a port of this computer (by id). */
  listeners: async (port: number): Promise<number[]> => {
    if (process.platform === "win32") {
      const out = await exec("netstat", ["-ano", "-p", "TCP"]).catch(() => "");
      const pids = out
        .split(/\r?\n/)
        .map((l) => l.trim().split(/\s+/))
        .filter((w) => /^TCP$/i.test(w[0]) && w[1]?.endsWith(`:${port}`) && /LISTEN/i.test(w[3] || ""))
        .map((w) => Number(w[4]));
      return [...new Set(pids.filter((p) => p > 0))];
    }
    const out = await exec("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"]).catch(() => "");
    return [
      ...new Set(
        out
          .split(/\s+/)
          .map(Number)
          .filter((p) => p > 0),
      ),
    ];
  },
  /** A process's program ("node.exe"), or "" when it can't be told. */
  nameOf: async (pid: number): Promise<string> => {
    if (process.platform === "win32")
      return (
        (await exec("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"]).catch(() => "")).match(
          /^"([^"]+)"/m,
        )?.[1] || ""
      );
    return (await exec("ps", ["-p", String(pid), "-o", "comm="]).catch(() => "")).trim();
  },
  /** Ends a process and what it started, by its id. */
  end: async (pid: number): Promise<void> => {
    if (process.platform === "win32") {
      await exec("taskkill", ["/PID", String(pid), "/T", "/F"]);
      return;
    }
    process.kill(pid, "SIGTERM");
  },
};

/** The one program that answers at an app's address on this computer: its id and name. Refused when it can't be told
 *  for sure, or is Archmarshal itself. */
async function programAt(a: LiveApp): Promise<{ pid: number; name: string } | null> {
  if (!LOCAL.test(a.url))
    throw new Refused(`${a.name} runs at ${a.url}, not on this computer: it can't be stopped from here.`);
  const port = portOf(a.url);
  if (!port || port === ports.api || proxyPorts().has(port))
    throw new Refused(`${a.url} is Archmarshal's own address: nothing is stopped there.`);
  const pids = await system.listeners(port);
  if (!pids.length) return null;
  if (pids.length > 1)
    throw new Refused(
      `More than one program listens at ${a.url} (processes ${pids.join(", ")}), so which one is ${a.name} can't be told: nothing is stopped. The user can stop it themselves.`,
    );
  const pid = pids[0];
  if (pid === process.pid || pid === process.ppid || pid <= 4)
    throw new Refused(`What answers at ${a.url} is Archmarshal itself or the system: it isn't stopped.`);
  return { pid, name: (await system.nameOf(pid)) || "a program" };
}

/** Ends the program and waits until the app stops answering (ten seconds at most). */
async function endAt(a: LiveApp, was: { pid: number }) {
  const now = await programAt(a);
  if (!now) return;
  if (now.pid !== was.pid)
    throw new Refused(
      `Another program answers at ${a.url} now (process ${now.pid}, not ${was.pid}): nothing was stopped. Ask the user again.`,
    );
  try {
    await system.end(now.pid);
  } catch (e) {
    throw new Refused(`It couldn't be ended (${(e as Error).message.split("\n")[0]}).`);
  }
  forget(a.url);
  for (const t0 = Date.now(); Date.now() - t0 < 10_000;) {
    if (!(await manifestOf(a.url, true)).manifest) return;
    await sleep(250);
  }
}

// ---- Which app they mean -------------------------------------------------------------------------------------------

async function pick(said: unknown): Promise<{ app: LiveApp; entry?: AppEntry }> {
  const q = text(said, 300),
    all = await liveApps();
  if (!q) throw new Refused("Say which app: its name, id or address (apps_list).");
  const low = q.toLowerCase().replace(/\/+$/, "");
  const app =
    all.find((a) => a.id.toLowerCase() === low) ||
    all.find((a) => a.url && a.url.toLowerCase() === low) ||
    all.find((a) => a.name.toLowerCase() === low) ||
    all.filter((a) => a.name.toLowerCase().includes(low)).find((_, i, l) => l.length === 1);
  if (!app) throw new Refused(`There is no app "${q.slice(0, 80)}". apps_list shows the ones there are.`);
  return { app, entry: app.builtIn ? undefined : readSettings().apps.find((e) => e.url === app.url) };
}
const builtIn = (a: LiveApp) =>
  new Refused(`${a.name} is part of Archmarshal: it's always there, and isn't started, stopped, added or removed.`);
const how = (s: AppEntry["start"]) => (s ? `${s.command}${s.cwd ? ` in ${s.cwd}` : ""}` : "");

// ---- The tools -----------------------------------------------------------------------------------------------------

const list: OwnTool = {
  name: "apps_list",
  label: ["Look at the apps", "Looking at the apps", "Looked at the apps"],
  kinds: ["chat", "code", "talk"],
  risk: "reads",
  description:
    "Archmarshal's apps: each one's name, id and address, whether it's on and running (or why not), its version, how many tools it offers the chat and which, whether it has a page, how Archmarshal starts it, and what it would like to use and was granted. Then the catalog: apps Archmarshal knows where to get, and an install under way. What an app may use is the user's to decide in Settings → Apps; no tool changes it.",
  parameters: { type: "object", properties: {} },
  run: async () => {
    const all = await liveApps(),
      entries = readSettings().apps;
    const rows = all.map((a) => {
      const e = entries.find((x) => x.url === a.url),
        tools = a.tools.filter((t) => !t.hidden);
      const state = a.builtIn
        ? "part of Archmarshal, always there"
        : !a.enabled
          ? "switched off (Settings → Apps)"
          : a.running
            ? `running${a.version ? ` (${a.version})` : ""}`
            : `not running: ${a.problem}`;
      const parts = [
        `- ${a.name} (id ${a.id}${a.builtIn ? "" : `, at ${a.url}`}): ${state}`,
        tools.length
          ? `${tools.length} tool${tools.length === 1 ? "" : "s"} (${tools
              .slice(0, 12)
              .map((t) => t.name)
              .join(", ")}${tools.length > 12 ? ", …" : ""})`
          : a.running || a.builtIn
            ? "no tools"
            : "",
        a.page ? "a page of its own" : "",
        a.builtIn
          ? ""
          : e?.start
            ? `Archmarshal starts it with ${how(e.start)}${e.start.auto ? ", also when Archmarshal starts" : ""}`
            : "how it's started isn't set",
        a.wants.length && e
          ? `would like ${a.wants.map((w) => `${WANTS[w] || w} (${e.grants[w] ? "granted" : "not granted"})`).join(", ")}`
          : "",
      ];
      return parts.filter(Boolean).join("; ");
    });
    let shop = "";
    try {
      shop = (await catalogView())
        .map(
          (c) =>
            `- ${c.name} (id ${c.id}): ${c.description} From ${c.repo}, answers at ${c.url}. ${c.added ? "In the list already." : c.installed ? `Downloaded into ${c.dir}, not in the list.` : "Not installed."}${c.job ? ` ${c.job.done ? (c.job.error ? `The last ${c.job.action} failed: ${c.job.error.split("\n")[0]}` : c.job.step) : `Under way: ${c.job.step}`}` : ""}`,
        )
        .join("\n");
    } catch {
      /* the catalog can't be read now */
    }
    return {
      text: `Apps:\n${rows.join("\n")}\n\nThe catalog (apps Archmarshal knows where to get; app_add installs one):\n${shop || "(nothing)"}\n\nWhat an app may use (AI models and keys, Gmail, Drive, Google Cloud) is the user's to decide, in Settings → Apps: no tool changes it, so tell them where if they ask.`,
    };
  },
};

const start: OwnTool = {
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

const stop: OwnTool = {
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

const restart: OwnTool = {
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

const add: OwnTool = {
  name: "app_add",
  label: ["Add an app", "Adding an app", "Added an app"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.catalog) || text(a.address),
  description:
    "Adds an app to Archmarshal, as Settings → Apps does: one of the catalog (catalog: its id; it's downloaded from GitHub, built, added and started, in the background), or one that runs already, by its address (address: like http://127.0.0.1:4100; it must answer as an app). The user is asked first, with what will be downloaded or run. A new app may use nothing it would like (AI models, Gmail, Drive) until the user grants it in Settings → Apps.",
  parameters: {
    type: "object",
    properties: {
      catalog: str("The id of an app of the catalog (apps_list)."),
      address: str("Or: the address an app answers at, like http://127.0.0.1:4100 (no path)."),
    },
  },
  run: async (a): Promise<OwnResult | Proposal> => {
    if (text(a.catalog)) {
      const q = text(a.catalog, 80).toLowerCase(),
        view = await catalogView();
      const v = view.find((c) => c.id === q) || view.find((c) => c.name.toLowerCase() === q);
      const c = v && catalogEntry(v.id);
      if (!v || !c)
        throw new Refused(
          `The catalog has no app "${q}". It has: ${view.map((x) => `${x.name} (${x.id})`).join(", ") || "nothing"}.`,
        );
      if (v.added) return { text: `${c.name} is in the list already (apps_list).` };
      if (v.job && !v.job.done) return { text: `${c.name} is being installed already: ${v.job.step}` };
      return {
        ask: `Install ${c.name} from ${c.repo}: download it into ${v.dir} (git clone)${v.installed ? " (it's there already, so it's only built)" : ""}, build it (${c.build.join(", then ")}), add it to Archmarshal and start it with ${c.start}, hidden in the background, now and whenever Archmarshal starts? It may use nothing it would like until you grant it in Settings → Apps.`,
        go: async () => {
          catalogInstall(c.id);
          return {
            text: `Installing ${c.name} has begun, in the background (downloading, building, then starting it); it takes a few minutes. apps_list shows how far it is. Tell the user, and that they decide in Settings → Apps what it may use.`,
          };
        },
      };
    }
    const url = text(a.address, 300).replace(/\/+$/, "");
    if (!url) throw new Refused("Say which app: catalog (an id of the catalog) or address.");
    if (!/^https?:\/\/[^\s/]+(:\d+)?$/.test(url))
      throw new Refused("An address looks like http://127.0.0.1:4100 (no path after it).");
    const local = LOCAL.test(url),
      port = portOf(url);
    if (local && (port === ports.api || proxyPorts().has(port)))
      throw new Refused(`${url} is Archmarshal's own address, not an app's.`);
    const entries = readSettings().apps;
    if (entries.some((e) => e.url === url)) return { text: `The app at ${url} is in the list already (apps_list).` };
    const { manifest: m, problem } = await manifestOf(url, true);
    if (!m) throw new Refused(`Nothing to add at ${url}: ${problem}.`);
    const twin = (await liveApps()).find((x) => !x.builtIn && x.id === m.id);
    if (twin) return { text: `${m.name} is in the list already, at ${twin.url}.` };
    const launch = local ? m.launch : undefined,
      tools = (m.tools || []).filter((t) => !t.hidden).length;
    return {
      ask: `Add ${m.name} (${url}) to Archmarshal? It offers ${tools} tool${tools === 1 ? "" : "s"} to the chat${m.page ? " and a page of its own" : ""}${launch ? `, and Archmarshal will start it when it isn't running (now and whenever Archmarshal starts) with ${how({ ...launch, auto: true })}, hidden` : ""}.${(m.wants || []).length ? ` It would like ${(m.wants || []).map((w) => WANTS[w] || w).join(", ")}: it gets none of that until you grant it in Settings → Apps.` : ""}${local ? "" : " This address isn't on this computer: what the chat asks it leaves your machine."}`,
      go: async () => {
        const now = readSettings().apps;
        if (now.some((e) => e.url === url)) return { text: `The app at ${url} is in the list already.` };
        const again = await manifestOf(url, true);
        if (
          again.manifest?.id !== m.id ||
          JSON.stringify(again.manifest?.launch || null) !== JSON.stringify(m.launch || null)
        )
          throw new Refused(`What answers at ${url} changed since the user was asked: nothing was added. Ask again.`);
        writeSettings({
          apps: [
            ...now,
            {
              url,
              enabled: true,
              grants: { ...NO_GRANTS },
              ...(launch ? { start: { cwd: launch.cwd, command: launch.command, auto: true } } : {}),
            },
          ],
        });
        return {
          text: `${m.name} is added: its tools are the chat's from the next message, and it shows under Apps in the left bar${m.page ? " with its page" : ""}. It may use nothing it would like until the user grants it in Settings → Apps: tell them.`,
        };
      },
    };
  },
};

const remove: OwnTool = {
  name: "app_remove",
  label: ["Remove an app", "Removing an app", "Removed an app"],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  about: (a) => text(a.app),
  description:
    "Takes an app out of Archmarshal's list: its tools leave the chat and its page the left bar, with what it was granted and how Archmarshal starts it. The app itself, its folder and its data stay as they are (it keeps running if it is). The user is asked first.",
  parameters: {
    type: "object",
    properties: { app: str("The app's name, id or address (apps_list).") },
    required: ["app"],
  },
  run: async (a): Promise<Proposal> => {
    const { app, entry } = await pick(a.app);
    if (app.builtIn || !entry) throw builtIn(app);
    const granted = (Object.keys(entry.grants) as (keyof AppEntry["grants"])[])
      .filter((g) => entry.grants[g])
      .map((g) => WANTS[g] || g);
    const goes = [
      granted.length ? `what you granted it (${granted.join(", ")})` : "",
      entry.start ? `how Archmarshal starts it (${how(entry.start)})` : "",
    ].filter(Boolean);
    return {
      ask: `Remove ${app.name} (${app.url}) from Archmarshal? Its tools leave the chat${app.page ? " and its page the left bar" : ""}${goes.length ? `; ${goes.join(" and ")} go${goes.length === 1 ? "es" : ""} with it` : ""}. The app itself, its folder and its data stay as they are${app.running ? ", and it keeps running" : ""}.`,
      go: async () => {
        const now = readSettings().apps;
        if (!now.some((e) => e.url === entry.url)) return { text: `${app.name} isn't in the list (any more).` };
        writeSettings({ apps: now.filter((e) => e.url !== entry.url) });
        dropProxy(entry.url);
        return {
          text: `${app.name} is removed from Archmarshal. The app itself and its data are as they were${app.running ? ", and it still runs" : ""}; adding it again (app_add with ${app.url}) brings it back, with nothing granted.`,
        };
      },
    };
  },
};

export const appTools: OwnTool[] = [list, start, stop, restart, add, remove];

export function appsGuide(_kind: Kind): string {
  return "Its apps: see them, what they offer and how they're started (apps_list); start, stop or restart one (app_start, app_stop, app_restart); add one from the catalog or by its address (app_add); remove one (app_remove). What an app may use (models, Gmail, Drive) is only the user's to change, in Settings → Apps.";
}
