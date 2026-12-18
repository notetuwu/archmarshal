// What would format a file now: the formatters its kind can have (Biome, the language server), which can't be
// used and why, which is chosen; what's said once a choice is made, and what a click on one that can't be used does.
import i18n from "i18next";
import { run } from "../../../commands";
import { prettierName, type FormatInfo } from "./store";
import { choiceFor } from "./choice";
import {
  extOf,
  FORMATTER,
  langOf,
  NO_FORMAT,
  PRETTIER_KNOWS,
  serverName,
  serverOf,
  type Choice,
  type Lang,
} from "./langs";

// ---- What would format a file now ----
/** A file's language server as the editor sees it: `state` as src/code/lsp/ says (none: no server for it, or not
 *  known); `format`: it said it formats (null: not known yet, it isn't running). */
export interface ServerNow {
  id: string;
  state: "ready" | "starting" | "installing" | "missing" | "failed" | "off" | "none";
  format: boolean | null;
  message?: string;
}
/** One formatter in the menu: `off` says why it can't be used now; `fix` what a click on it does then. */
export interface Entry {
  choice: Choice;
  name: string;
  hint: string;
  off?: string;
  fix?: "prettier" | "install" | "restart" | "lsp";
}
export interface Formatters {
  lang: Lang;
  choice: Choice;
  entries: Entry[];
  /** What formats it now: its name ("Biome", "TypeScript"), null for nothing. */
  now: { by: "prettier" | "server"; name: string; full: string } | null;
  /** The choice can't be met now: by itself is used instead. */
  unmet: boolean;
}
/** Biome for this file: the folder's own or the downloaded, with its version (null: none; undefined: not known yet). */
export function prettierOf(
  info: FormatInfo | null | false,
): { by: "own" | "download"; version?: string } | null | undefined {
  if (info === false) return null;
  if (!info) return undefined;
  if (info.own) return { by: "own", version: info.own };
  if (info.download.ready) return { by: "download", version: info.download.version };
  return null;
}

/** The formatters a file can have, which is chosen, and which would format it now. `prettier`: what the server said
 *  of the file's folder (null: not yet; false: there's no folder to ask about, so none). */
export function formattersFor(
  path: string,
  prettier: FormatInfo | null | false,
  server: ServerNow | null,
): Formatters | null {
  const lang = langOf(path);
  if (!lang) return null;
  const choice = choiceFor(lang.id),
    knows = PRETTIER_KNOWS.has(extOf(path));
  const p = knows ? prettierOf(prettier) : null;
  const sid = serverOf(lang.id),
    s = sid && !NO_FORMAT.has(sid) ? server || { id: sid, state: "none" as const, format: null } : null;
  const entries: Entry[] = [];
  // (Biome: there, or not installed; the server: running and formatting, starting, missing, stopped.)
  if (knows)
    entries.push(
      p
        ? {
            choice: "prettier",
            name: FORMATTER,
            hint:
              p.by === "own"
                ? p.version
                  ? i18n.t("codeTools:format.hint.ownVersion", { version: p.version })
                  : i18n.t("codeTools:format.hint.own")
                : p.version
                  ? i18n.t("codeTools:format.hint.downloadedVersion", { version: p.version })
                  : i18n.t("codeTools:format.hint.downloaded"),
          }
        : p === undefined
          ? { choice: "prettier", name: FORMATTER, hint: i18n.t("codeTools:format.hint.checking") }
          : {
              choice: "prettier",
              name: FORMATTER,
              hint: i18n.t("codeTools:format.hint.notInstalled"),
              off: i18n.t("codeTools:format.off.noPrettier"),
              fix: "prettier",
            },
    );
  const sOk = !!s && (s.state === "ready" ? s.format !== false : s.state === "starting" || s.state === "installing");
  if (s) {
    const name = serverName(s.id);
    entries.push(
      s.state === "ready" && s.format === false
        ? {
            choice: "server",
            name,
            hint: i18n.t("codeTools:format.hint.cantFormat", { lang: lang.name }),
            off: i18n.t("codeTools:format.off.cantFormat", { server: name, lang: lang.name }),
          }
        : s.state === "ready"
          ? { choice: "server", name, hint: i18n.t("codeTools:format.hint.server") }
          : s.state === "starting" || s.state === "installing"
            ? {
                choice: "server",
                name,
                hint:
                  s.state === "starting"
                    ? i18n.t("codeTools:format.hint.starting")
                    : i18n.t("codeTools:format.hint.installing"),
              }
            : s.state === "missing"
              ? {
                  choice: "server",
                  name,
                  hint: i18n.t("codeTools:format.hint.notInstalled"),
                  off: s.message
                    ? i18n.t("codeTools:format.off.missingError", { server: name, error: s.message })
                    : i18n.t("codeTools:format.off.missing", { server: name }),
                  fix: "lsp",
                }
              : s.state === "none"
                ? {
                    choice: "server",
                    name,
                    hint: i18n.t("codeTools:format.hint.notRunning"),
                    off: i18n.t("codeTools:format.off.notRunning", { server: name }),
                    fix: "lsp",
                  }
                : {
                    choice: "server",
                    name,
                    hint: i18n.t("codeTools:format.hint.stopped"),
                    off: s.message
                      ? i18n.t("codeTools:format.off.stoppedError", { server: name, error: s.message })
                      : i18n.t("codeTools:format.off.stopped", { server: name }),
                    fix: "restart",
                  },
    );
  }
  const auto = p
    ? { by: "prettier" as const, name: FORMATTER, full: prettierName({ by: p.by, version: p.version }) }
    : s && s.state === "ready" && s.format
      ? { by: "server" as const, name: serverName(s.id), full: serverName(s.id) }
      : null;
  const autoHint = !knows
    ? s
      ? i18n.t("codeTools:format.hint.autoServer")
      : i18n.t("codeTools:format.hint.autoNothing")
    : s
      ? i18n.t("codeTools:format.hint.autoBoth")
      : i18n.t("codeTools:format.hint.autoPrettier");
  entries.unshift({ choice: "auto", name: i18n.t("codeTools:format.automatic"), hint: autoHint });
  let now = auto,
    unmet = false;
  if (choice === "prettier") {
    if (p) now = auto;
    else if (p === null || !knows) unmet = true;
  }
  if (choice === "server") {
    if (s && sOk) now = { by: "server", name: serverName(s.id), full: serverName(s.id) };
    else unmet = true;
  }
  return { lang, choice, entries, now, unmet };
}

/** What's said once a choice was made. */
export const choiceSaid = (name: string, c: Choice, server: string | null) =>
  c === "auto"
    ? i18n.t("codeTools:format.saidAuto", { lang: name })
    : c === "prettier"
      ? i18n.t("codeTools:format.saidPrettier", { lang: name })
      : i18n.t("codeTools:format.saidServer", { lang: name, server: serverName(server) });
/** What a click on a formatter that can't be used now does: leads to where it's installed, or starts it again
 *  (`restart`, the status bar's; else the command). */
export function fixIt(fix: NonNullable<Entry["fix"]>, o: { restart?: () => void; install?: () => void } = {}) {
  if (fix === "prettier") run("settings.editor");
  else if (fix === "restart") {
    if (o.restart) o.restart();
    else run("lsp.restart");
  } else if (fix === "install" && o.install) o.install();
  else run("settings.lsp");
}
