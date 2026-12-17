// Formatting a file, or what's selected in it, as an editor with the Prettier extension does: a file Prettier
// understands is formatted by Prettier (the folder's own, else one downloaded: server/code/format.ts), any other by
// its language server, if that knows how. The new text goes in as the changes that make it (a diff), in one step
// that one undo takes back, so the cursor, the selection and the scroll stay where they belong. A syntax error is
// said with its line, and nothing changes. Used by "Format the file" (Shift+Alt+F, lsp.ts's command), "Format the
// selection" (here) and, when it's switched on, saving (CodeSpace.tsx, through formatFile).
// Which of the two is asked first is the person's choice for the kind of file (./format-choice.ts: by itself, Prettier
// or the language server); a choice that can't be met now falls back to by itself, said once.
import i18n from "i18next";
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { indentUnit } from "@codemirror/language";
import { diff } from "@codemirror/merge";
import { LSPPlugin } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";
import { pick, setEditorCommands, type PickItem } from "../../commands";
import { fileOf, hostOf } from "./shared";
import { formatInfo, noteFormatted, prettier, prettierName, type FormatInfo } from "./format-store";
import {
  choiceFor,
  choiceSaid,
  dirOf,
  extOf,
  fixIt,
  formattersFor,
  langOf,
  PRETTIER_KNOWS,
  serverName,
  serverFormats,
  serverOf,
  setChoice,
  setServerProbe,
  unmetNote,
  type Choice,
  type Formatters,
  type ServerNow,
} from "./format-choice";

const locked = () => i18n.t("codeTools:menu.readOnly");

/** One file to format: its text now, a way to put changes into it, and its editor when it's shown (the language
 *  server needs that). */
export interface FormatJob {
  path: string;
  at: { root: string; rel: string } | null;
  text(): string | null;
  /** Puts the changes in (places in the text as it was sent), as one step; false: they couldn't be. */
  apply(changes: { from: number; to: number; insert: string }[]): boolean;
  view: EditorView | null;
  /** Only this stretch (offsets in the text). */
  range?: [number, number];
}
/** What came of it: `ok` when it was formatted (changed or already as it should be); `note` says so, or why not. */
export interface Formatted {
  ok: boolean;
  changed?: boolean;
  by?: string;
  note: string;
  /** Nothing could format it (not a failure). */ none?: boolean;
  /** The kind of file's chosen formatter couldn't be used, and this is the first time that's said (it's in `note`). */ fell?: boolean;
}

/** Formats a file with the formatter chosen for its kind (by itself: Prettier first, then the language server). */
export async function formatFile(job: FormatJob): Promise<Formatted> {
  const lang = langOf(job.path),
    choice: Choice = lang ? choiceFor(lang.id) : "auto";
  let fell = "";
  // (A choice that can't be met is said in front of what happened instead.)
  const told = (r: Formatted): Formatted => (fell ? { ...r, fell: true, note: `${fell} ${r.note}` } : r);
  if (choice === "server") {
    const sent = job.text();
    if (sent == null) return { ok: false, note: i18n.t("codeTools:format.notOpen") };
    const r = await byServer(job, sent);
    if (r) return r;
    fell = unmetNote(lang!, "server", serverOf(lang!.id));
  }
  return told(
    await byItself(job, choice, (note) => {
      fell = fell || note;
    }),
  );
}
/** Prettier, then the language server (unless that was asked already: `choice` "server"). */
async function byItself(job: FormatJob, choice: Choice, unmet: (note: string) => void): Promise<Formatted> {
  const sent = job.text();
  if (sent == null) return { ok: false, note: i18n.t("codeTools:format.notOpen") };
  const lang = langOf(job.path);
  let why: "none" | "unknown" | "big" | "" = "";
  if (job.at) {
    let a;
    try {
      a = await prettier(job.at.root, job.at.rel, sent, job.range);
    } catch (e) {
      return { ok: false, note: i18n.t("codeTools:format.prettierError", { error: (e as Error).message }) };
    }
    if ("text" in a) {
      const by = prettierName(a);
      if (a.text === sent)
        return done(
          job.path,
          by,
          false,
          job.range ? i18n.t("codeTools:format.selectionAlready") : i18n.t("codeTools:format.already"),
        );
      if (job.text() !== sent) return { ok: false, by, note: i18n.t("codeTools:format.changedMeanwhile") };
      // (Prettier gives the whole text back; what goes in is only where it differs.)
      const changes = diff(sent, a.text, { scanLimit: 20000, timeout: 400 }).map((c) => ({
        from: c.fromA,
        to: c.toA,
        insert: a.text.slice(c.fromB, c.toB),
      }));
      if (!job.apply(changes)) return { ok: false, by, note: i18n.t("codeTools:format.changedMeanwhile") };
      return done(job.path, by, true, i18n.t("codeTools:format.done", { formatter: by }));
    }
    if ("error" in a)
      return {
        ok: false,
        by: prettierName(a),
        note: a.line
          ? i18n.t("codeTools:format.syntaxErrorAt", { formatter: prettierName(a), line: a.line, error: a.error })
          : i18n.t("codeTools:format.syntaxError", { formatter: prettierName(a), error: a.error }),
      };
    if (a.skip === "ignored")
      return {
        ok: false,
        none: true,
        by: prettierName(a),
        note: i18n.t("codeTools:format.ignored", { file: job.at.rel.split("/").pop() }),
      };
    why = a.skip;
    if (choice === "prettier" && lang && (a.skip === "none" || a.skip === "unknown"))
      unmet(unmetNote(lang, "prettier"));
  }
  // The language server, for what Prettier doesn't do.
  const r = choice === "server" ? null : await byServer(job, sent);
  if (r) return r;
  return {
    ok: false,
    none: true,
    note:
      why === "none"
        ? job.view && LSPPlugin.get(job.view)
          ? i18n.t("codeTools:format.noneInstallPrettier")
          : i18n.t("codeTools:format.noneInstall")
        : why === "big"
          ? i18n.t("codeTools:format.tooBig")
          : job.range
            ? i18n.t("codeTools:format.neitherSelection")
            : i18n.t("codeTools:format.neither"),
  };
}
function done(path: string, by: string, changed: boolean, note: string): Formatted {
  noteFormatted(path, by);
  return { ok: true, changed, by, note };
}

/** The file's language server formats it, when it's running and knows how (null: it can't). */
async function byServer(job: FormatJob, sent: string): Promise<Formatted | null> {
  const view = job.view,
    p = view && LSPPlugin.get(view);
  if (!view || !p || !p.client.connected || view.state.facet(fileOf) !== job.path) return null;
  const caps = p.client.serverCapabilities;
  if (job.range ? !caps?.documentRangeFormattingProvider : !caps?.documentFormattingProvider) return null;
  const doc = view.state.doc,
    unit = view.state.facet(indentUnit);
  const options: lsp.FormattingOptions = { tabSize: view.state.tabSize, insertSpaces: !unit.includes("\t") };
  const lang = langOf(job.path),
    by = serverName(lang && serverOf(lang.id));
  let edits: lsp.TextEdit[] | null;
  try {
    p.client.sync();
    edits = job.range
      ? await p.client.request<lsp.DocumentRangeFormattingParams, lsp.TextEdit[] | null>(
          "textDocument/rangeFormatting",
          {
            textDocument: { uri: p.uri },
            range: { start: p.toPosition(job.range[0], doc), end: p.toPosition(job.range[1], doc) },
            options,
          },
        )
      : await p.client.request<lsp.DocumentFormattingParams, lsp.TextEdit[] | null>("textDocument/formatting", {
          textDocument: { uri: p.uri },
          options,
        });
  } catch (e) {
    return {
      ok: false,
      by,
      note: i18n.t("codeTools:format.serverError", { server: by, error: (e as Error)?.message || String(e) }),
    };
  }
  if (!edits?.length)
    return done(
      job.path,
      by,
      false,
      job.range ? i18n.t("codeTools:format.selectionAlready") : i18n.t("codeTools:format.already"),
    );
  if (job.text() !== sent || view.state.doc !== doc)
    return { ok: false, by, note: i18n.t("codeTools:format.changedMeanwhile") };
  const changes = edits.map((e) => ({
    from: p.fromPosition(e.range.start, doc),
    to: p.fromPosition(e.range.end, doc),
    insert: e.newText.replace(/\r\n?/g, "\n"),
  }));
  if (!job.apply(changes)) return { ok: false, by, note: i18n.t("codeTools:format.changedMeanwhile") };
  return done(job.path, by, true, i18n.t("codeTools:format.done", { formatter: by }));
}

/** A job for the file a view shows. */
function jobOf(view: EditorView, range?: [number, number]): FormatJob {
  const path = view.state.facet(fileOf),
    host = view.state.facet(hostOf);
  return {
    path,
    at: path ? (host?.locate(path) ?? null) : null,
    view,
    range,
    text: () => (view.state.facet(fileOf) === path ? view.state.doc.toString() : null),
    apply: (changes) => {
      if (view.state.facet(fileOf) !== path || view.state.readOnly) return false;
      view.dispatch({ changes, userEvent: "format" });
      return true;
    },
  };
}
/** "Format the file" and "Format the selection", run on a view: says how it went. `noServer`: what to say instead
 *  when nothing can format it (lsp.ts says what's up with the language server). */
export async function formatView(view: EditorView, o: { selection?: boolean; noServer?: () => void } = {}) {
  const say = (text: string, ok?: boolean) => view.state.facet(hostOf)?.say(text, ok);
  if (view.state.readOnly) return say(locked());
  const sel = view.state.selection.main;
  if (o.selection && sel.empty) return say(i18n.t("codeTools:format.selectFirst"));
  const r = await formatFile(jobOf(view, o.selection ? [sel.from, sel.to] : undefined));
  // (A kind of file only a language server formats, and that isn't running: lsp.ts says what's up with it.)
  const p = LSPPlugin.get(view),
    path = view.state.facet(fileOf),
    lang = langOf(path);
  // (Its server never formats, Pyright say: installing or starting it wouldn't help.)
  if (r.none && lang && !PRETTIER_KNOWS.has(extOf(path)) && !serverFormats(lang.id))
    return say(i18n.t("codeTools:format.nothingFormats", { lang: lang.name }));
  if (r.none && o.noServer && !PRETTIER_KNOWS.has(extOf(path)) && !(p && p.client.connected)) return o.noServer();
  say(r.note, r.ok);
}
/** Why "Format the file" (or the selection) can't work in this view now ("": it can, or it's for the command to
 *  find out: Prettier is asked only when it's run). */
export function formatOff(state: EditorState, view: EditorView, selection = false): string {
  if (state.readOnly) return locked();
  if (selection && state.selection.main.empty) return i18n.t("codeTools:format.selectFirst");
  const path = state.facet(fileOf),
    host = state.facet(hostOf);
  if (path && host?.locate(path) && PRETTIER_KNOWS.has(extOf(path))) return "";
  const p = LSPPlugin.get(view),
    caps = p && p.client.connected ? p.client.serverCapabilities : null;
  if (!p || !p.client.connected) return i18n.t("codeTools:format.offNoServer");
  if (caps && !(selection ? caps.documentRangeFormattingProvider : caps.documentFormattingProvider))
    return selection ? i18n.t("codeTools:format.offSelection") : i18n.t("codeTools:format.offFile");
  return "";
}

/** Formats a file as it's saved (CodeSpace.tsx, when Settings → Code editor → Saving says so), shown or not: what to
 *  say when it couldn't be ("" when it was, or when nothing formats this kind of file). */
export async function formatForSave(
  path: string,
  at: { root: string; rel: string } | null,
  e: {
    docText(path: string): string | null;
    edit(path: string, changes: { from: number; to: number; insert: string }[]): boolean;
    viewOf(path: string): EditorView | null;
  },
): Promise<string> {
  const r = await formatFile({
    path,
    at,
    view: e.viewOf(path),
    text: () => e.docText(path),
    apply: (changes) => e.edit(path, changes),
  });
  if (r.ok) return r.fell ? r.note : "";
  return r.none && !r.fell
    ? ""
    : i18n.t("codeTools:format.savedUnformatted", {
        file: path.split("/").pop(),
        reason: r.note.replace(` ${i18n.t("codeTools:format.unchanged")}`, ""),
      });
}

// What the file's language server says it can do, for the status bar's formatter (format-menu.tsx), which can't load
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
