// What the editor adds to formatting once it's loaded: the probe that tells the status bar what the language server
// can do, "Pick the formatter for this kind of file", and the commands. Loaded for these side effects (index.ts).
import i18n from "i18next";
import type { EditorView } from "@codemirror/view";
import { LSPPlugin } from "@codemirror/lsp-client";
import { pick, setEditorCommands, type PickItem } from "../../../commands";
import { fileOf, hostOf } from "../shared";
import { formatInfo, type FormatInfo } from "./store";
import { dirOf, setChoice, setServerProbe } from "./choice";
import { extOf, langOf, PRETTIER_KNOWS, serverOf } from "./langs";
import { choiceSaid, fixIt, formattersFor, type Formatters, type ServerNow } from "./formatters";
import { formatView } from "./view";

// What the file's language server says it can do, for the status bar's formatter (FormatStatus.tsx), which can't load
// the editor's code itself.
setServerProbe((view) => {
  const p = LSPPlugin.get(view);
  if (!p) return null;
  const c = p.client.connected ? p.client.serverCapabilities : null;
  return {
    connected: p.client.connected,
    format: c ? !!c.documentFormattingProvider : null,
    range: c ? !!c.documentRangeFormattingProvider : null,
  };
});

/** "Pick the formatter for this kind of file": the status bar's menu, in the palette's box. */
async function pickFormatter(view: EditorView) {
  const path = view.state.facet(fileOf),
    host = view.state.facet(hostOf),
    say = (t: string, ok?: boolean) => host?.say(t, ok);
  const lang = langOf(path);
  if (!lang) return say(i18n.t("codeTools:format.noFormatter"));
  const at = path ? (host?.locate(path) ?? null) : null;
  let info: FormatInfo | false = false;
  if (at && PRETTIER_KNOWS.has(extOf(path))) {
    try {
      info = await formatInfo(dirOf(at));
    } catch {
      /* as if there were none */
    }
  }
  const p = LSPPlugin.get(view),
    sid = serverOf(lang.id);
  const server: ServerNow | null = sid
    ? {
        id: sid,
        state: p ? (p.client.connected ? "ready" : "starting") : "none",
        format: p && p.client.connected ? !!p.client.serverCapabilities?.documentFormattingProvider : null,
      }
    : null;
  const f: Formatters | null = formattersFor(path, info, server);
  if (!f) return;
  const items: PickItem[] = f.entries.map((e) => ({
    label: `${e.choice === f.choice ? "✓ " : ""}${e.name}`,
    description: e.hint + (e.off && e.fix ? ` · ${fixWords()[e.fix]}` : ""),
  }));
  const it = await pick(i18n.t("codeTools:format.pickTitle", { lang: f.lang.name }), items);
  if (!it) return;
  const e = f.entries[items.indexOf(it)];
  if (e.off) {
    say(e.off);
    if (e.fix) fixIt(e.fix);
    return;
  }
  setChoice(f.lang.id, e.choice);
  say(choiceSaid(f.lang.name, e.choice, sid), true);
}
const fixWords = () => ({
  prettier: i18n.t("codeTools:format.fix.prettier"),
  lsp: i18n.t("codeTools:format.fix.lsp"),
  install: i18n.t("common:actions.install"),
  restart: i18n.t("codeTools:format.fix.restart"),
});

setEditorCommands({
  "editor.formatSelection": (view) => {
    void formatView(view, { selection: true });
    return true;
  },
  "editor.pickFormatter": (view) => {
    void pickFormatter(view);
    return true;
  },
});
