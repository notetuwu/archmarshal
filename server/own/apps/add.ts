// Adding an app, from the catalog or by its address (app_add), and taking one out of the list (app_remove).
import type { AppEntry } from "../../../shared/types";
import { catalogEntry, catalogInstall, catalogView } from "../../apps/catalog";
import { liveApps, manifestOf } from "../../apps/registry";
import { dropProxy, proxyPorts } from "../../proxy";
import { ports } from "../../share";
import { readSettings, writeSettings } from "../../store";
import type { OwnResult, OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { text, str, how, LOCAL, portOf, WANTS, NO_GRANTS, pick, builtIn } from "./helpers";

export const add: OwnTool = {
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

export const remove: OwnTool = {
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
