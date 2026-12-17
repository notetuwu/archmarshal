// Seeing the apps, what each offers, and the catalog (apps_list).
import { catalogView } from "../../apps/catalog";
import { liveApps } from "../../apps/registry";
import { readSettings } from "../../store";
import type { OwnTool } from "../tools";
import { how, WANTS } from "./helpers";

// ---- The tools -----------------------------------------------------------------------------------------------------

export const list: OwnTool = {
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
