// What a model says for a setting, made a value, and a value said in plain words.
import { MANNERS } from "../../../shared/manner";
import { sayValue, type SettingDef } from "../../../shared/own-settings";
import { projectList } from "../../projects";
import { chatModel, pickModel } from "../models/pick";
import type { OwnContext } from "../tools";
import { Refused } from "../where";
import { text, browserOf } from "./browser";

// ---- What a model says, made a value ------------------------------------------------------------------------------

const BOOL: Record<string, boolean> = {
  on: true,
  off: false,
  yes: true,
  no: false,
  true: true,
  false: false,
  "1": true,
  "0": false,
  enabled: true,
  disabled: false,
  enable: true,
  disable: false,
};
const INSTALLED: Record<string, boolean> = {
  installed: true,
  install: true,
  download: true,
  yes: true,
  true: true,
  removed: false,
  remove: false,
  uninstall: false,
  delete: false,
  no: false,
  false: false,
};

export async function valueOf(s: SettingDef, raw: unknown, ctx: OwnContext): Promise<unknown> {
  const said = text(raw, s.most ? s.most + 50 : 300),
    low = said.toLowerCase();
  const bad = (why: string): never => {
    throw new Refused(`"${said.slice(0, 80)}" isn't a value for "${s.title}": ${why}`);
  };
  switch (s.kind) {
    case "bool": {
      const v = typeof raw === "boolean" ? raw : BOOL[low];
      return v === undefined ? bad("say on or off.") : v;
    }
    case "installed": {
      const v = typeof raw === "boolean" ? raw : INSTALLED[low];
      return v === undefined ? bad("say install or remove.") : v;
    }
    case "model": {
      if (!low || low === "none" || low === "default" || low === "the chat's own") return "";
      return (await pickModel(said, chatModel(ctx.chatId))).id;
    }
    case "choice": {
      const hit =
        s.choices!.find(([v, label]) => String(v).toLowerCase() === low || label.toLowerCase() === low) ||
        s
          .choices!.filter(([v, label]) => `${v} ${label}`.toLowerCase().includes(low) && low)
          .find((_, i, l) => l.length === 1);
      return hit ? hit[0] : bad(`it's one of ${allowed(s)}.`);
    }
    case "number": {
      const choice = s.choices?.find(([, label]) => label.toLowerCase() === low);
      if (choice) return choice[0];
      const m = low
        .replace(/[\s,_]/g, "")
        .replace(new RegExp(`${s.unit || "~"}$`), "")
        .replace(/(tokens?|seconds?|s|ms|px|%)$/, "")
        .match(/^(\d+(?:\.\d+)?)(k|m)?$/);
      if (!m) return bad(`say a number${s.unit ? ` of ${s.unit}` : ""}.`);
      const v = Number(m[1]) * (m[2] === "m" ? 1048576 : m[2] === "k" ? 1024 : 1);
      if (v < s.min! || v > s.max!) return bad(`it's ${s.min} to ${s.max}${s.unit ? ` ${s.unit}` : ""}.`);
      return s.unit === "tokens" || s.unit === "px" || s.unit === "%" || s.unit === "milliseconds"
        ? Math.round(v)
        : Math.round(v * 10) / 10;
    }
    case "text": {
      if (s.id === "theme.accent")
        return /^#[0-9a-f]{6}$/i.test(said) ? said.toLowerCase() : bad("give it as #rrggbb.");
      if (s.id === "start") {
        const m = said.match(/^(new|last|project|app)\b\s*:?\s*(.*)$/i);
        if (!m) return bad('say "new", "last", "project <name>" or "app <id>".');
        const show = m[1].toLowerCase(),
          what = m[2].trim();
        if (show === "new" || show === "last") return { show, project: "", app: "" };
        if (show === "project") {
          const p =
            projectList().find((x) => x.id === what) ||
            projectList().find((x) => x.name.toLowerCase() === what.toLowerCase());
          return p ? { show, project: p.id, app: "" } : bad(`there is no project "${what}" (projects_list).`);
        }
        return what ? { show, project: "", app: what } : bad("say which app (its id).");
      }
      // (A manner: a preset by its id or name, or one of the person's own as the page listed them.)
      if (s.id === "talk.manner") {
        const own = String(browserOf(ctx.chatId)?.["talk.ownManners"] || "")
          .split(";")
          .map((n) => n.trim())
          .filter(Boolean);
        const hit =
          MANNERS.find((m) => m.id === low || m.name.toLowerCase() === low)?.name ||
          own.find((n) => n.toLowerCase() === low);
        return (
          hit ||
          bad(
            `it's one of ${MANNERS.map((m) => m.name).join(", ")}${own.length ? `, or one of the user's own: ${own.join(", ")}` : ""}.`,
          )
        );
      }
      if (said.length > (s.most || 300)) return bad(`it's at most ${s.most} characters.`);
      if (s.id === "theme.brand" && !said) return bad("it needs a name.");
      return said;
    }
  }
  return bad("it can only be read.");
}
export const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const sayStart = (v: any) =>
  typeof v === "string"
    ? v
    : v?.show === "project"
      ? `project ${projectList().find((p) => p.id === v.project)?.name || v.project}`
      : v?.show === "app"
        ? `app ${v.app}`
        : v?.show;
export const say = (s: SettingDef, v: unknown) =>
  s.id === "start"
    ? sayStart(v)
    : s.id === "theme.preset" && v === ""
      ? "none (changed by hand)"
      : (s.id === "chat.instructions" || s.id === "talk.mannerWords") && typeof v === "string" && v.length > 160
        ? `"${v.slice(0, 160)}…"`
        : sayValue(s, v);

export const allowed = (s: SettingDef) =>
  s.kind === "bool"
    ? "on or off"
    : s.kind === "installed"
      ? "install or remove"
      : s.kind === "model"
        ? "a model's name or id (models_list), or none"
        : s.choices && s.kind === "choice"
          ? s.choices
              .map(([v, label]) => (String(v).toLowerCase() === label.toLowerCase() ? label : `${label} (${v})`))
              .join(", ")
          : s.kind === "number"
            ? `${s.min} to ${s.max}${s.unit ? ` ${s.unit}` : ""}`
            : s.id === "start"
              ? 'new, last, "project <name>" or "app <id>"'
              : s.kind === "text"
                ? `text, at most ${s.most} characters`
                : "only read";
