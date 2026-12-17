// Formatting one file (or a stretch of it) with the formatter chosen for its kind: Prettier through the server, or
// the language server (by-server.ts). The new text goes in as the changes that make it, in one step.
import i18n from "i18next";
import type { EditorView } from "@codemirror/view";
import { diff } from "@codemirror/merge";
import { LSPPlugin } from "@codemirror/lsp-client";
import { prettier, prettierName } from "./store";
import { choiceFor, unmetNote } from "./choice";
import { langOf, serverOf, type Choice } from "./langs";
import { byServer, done } from "./by-server";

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
