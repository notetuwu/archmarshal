// The commands that go to other files: go to a definition (its file opened in a tab), and the places a name leads
// to (references, several definitions) in a peek with every file (ext/peek/).
import { EditorView } from "@codemirror/view";
import { LSPPlugin } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";
import i18n from "i18next";
import { peekOpen, type PeekFill, type PeekPlace } from "../ext/peek";
import { covers, judge, locsOf, spotAt } from "../ext/here";
import { getFile } from "../files";
import type { LspCtx } from "./types";
import type { Files } from "./workspace";
import { fromUri, keyOf, nameFor, posIn } from "./uri";

const CAP = {
  definition: "definitionProvider",
  typeDefinition: "typeDefinitionProvider",
  implementation: "implementationProvider",
} as const;

/** What a note calls the thing at the cursor, and why there's nothing for it (`what`: "definition"). */
/** `off`: there's no name at the cursor (a comment, a word of the language, blank space), so the server isn't asked
 *  (some answer for a keyword with the name it introduces); `nothing`: what's said when there's nothing to go to. */
function about(view: EditorView, what: string) {
  const s = spotAt(view.state, view.state.selection.main.head),
    n = s.text;
  void what;
  const nothing =
    s.kind === "blank"
      ? i18n.t("code:lsp.spot.blank")
      : s.kind === "comment"
        ? i18n.t("code:lsp.spot.comment")
        : s.kind === "keyword"
          ? i18n.t("code:lsp.spot.keyword", { word: n })
          : s.kind === "string"
            ? i18n.t("code:lsp.spot.string")
            : null;
  return { name: n, nothing, off: s.kind !== "name" && s.kind !== "string" };
}

export function navigation(ctx: LspCtx) {
  const { host } = ctx;
  /** Goes to a place in a file (its tab opened when it's another file). */
  async function goTo(from: EditorView, loc: lsp.Location) {
    const plugin = LSPPlugin.get(from);
    const same = plugin && keyOf(plugin.uri) === keyOf(loc.uri);
    const view = same ? from : ((await (plugin?.client.workspace as Files | undefined)?.displayFile(loc.uri)) ?? null);
    if (!view) return;
    const pos = posIn(view.state.doc, loc.range.start);
    view.dispatch({
      selection: { anchor: pos },
      effects: EditorView.scrollIntoView(pos, { y: "center" }),
      userEvent: "select.definition",
    });
    view.focus();
  }
  /** Shows places (references, several definitions) in a peek under the cursor's line (ext/peek.tsx): the code
   *  around each, an open file's as it is in its tab, any other's from the disk. */
  async function choose(from: EditorView, locs: lsp.Location[], what: string, fill: PeekFill = peekOpen(from, what)) {
    const texts = new Map<string, string | null>(),
      names = new Map<string, string | null>();
    const places: PeekPlace[] = [];
    for (const loc of locs.slice(0, 400)) {
      const k = keyOf(loc.uri),
        path = names.get(k) ?? (names.set(k, await nameFor(loc.uri, host, ctx.open())), names.get(k)!);
      if (!texts.has(k)) {
        const doc = path ? host.doc(path) : null;
        if (doc) texts.set(k, doc.toString());
        else {
          const at = path ? host.locate(path) : null;
          texts.set(
            k,
            at
              ? await getFile(at.root, at.rel).then(
                  (f) => f.text ?? null,
                  () => null,
                )
              : null,
          );
        }
      }
      places.push({
        path: path || fromUri(loc.uri),
        text: texts.get(k) ?? null,
        from: loc.range.start,
        to: loc.range.end,
        go: (at) => void goTo(from, at ? { uri: loc.uri, range: { start: at, end: at } } : loc),
      });
    }
    fill(places);
  }
  /** Where the name at the cursor leads (definition, type definition, implementations): gone to when it's one place,
   *  else shown in a peek (`peek`: in a peek even when it's one). It never does nothing: when there's nowhere to go,
   *  a note (or the peek) says why. On a name's own definition, "definition" shows where it's used instead, as VS
   *  Code does (Ctrl+click and F12 there). */
  async function jump(view: EditorView, kind: "definition" | "typeDefinition" | "implementation", peek = false) {
    const p = ctx.ready(view);
    if (!p) return ctx.noServer(view);
    const what = kind === "typeDefinition" ? "type definition" : kind;
    if (p.client.serverCapabilities && !p.client.serverCapabilities[CAP[kind]])
      return host.say(
        kind === "definition"
          ? i18n.t("code:lsp.cant.definition")
          : kind === "typeDefinition"
            ? i18n.t("code:lsp.cant.typeDefinition")
            : i18n.t("code:lsp.cant.implementation"),
      );
    const head = view.state.selection.main.head,
      uri = p.uri,
      pos = p.toPosition(head),
      { name, nothing, off } = about(view, what);
    if (off && nothing) return host.say(nothing);
    p.client.sync();
    const fill = peek ? peekOpen(view, what) : null;
    const tell = (text: string) => (fill ? fill(text) : host.say(text));
    try {
      const all = locsOf(
        await p.client.request<
          lsp.TextDocumentPositionParams,
          lsp.Location | lsp.Location[] | lsp.LocationLink[] | null
        >(`textDocument/${kind}`, { textDocument: { uri }, position: pos }),
      );
      if (kind === "definition" && judge.atDefinition(all, uri, pos)) return references(view, true);
      // (A class's or a function's own name is among its implementations, and a type is its own type definition:
      // the place the cursor is on isn't somewhere to go.)
      const locs = kind === "definition" ? all : all.filter((l) => !covers(l, uri, pos));
      if (!locs.length) {
        if (all.length)
          return tell(
            kind === "implementation"
              ? i18n.t("code:lsp.found.onlyImplementation", { name })
              : i18n.t("code:lsp.found.ownType", { name }),
          );
        return tell(
          nothing ||
            (kind === "definition"
              ? i18n.t("code:lsp.found.noDefinition", { name })
              : kind === "typeDefinition"
                ? i18n.t("code:lsp.found.noTypeDefinition", { name })
                : i18n.t("code:lsp.found.noImplementation", { name })),
        );
      }
      if (locs.length === 1 && !fill) await goTo(view, locs[0]);
      else await choose(view, locs, what, fill || undefined);
    } catch (e) {
      tell(i18n.t("code:lsp.found.error", { error: (e as Error)?.message || e }));
    }
  }
  /** Where the name at the cursor is used, in a peek (`fromDefinition`: asked for its definition while on it). */
  function references(view: EditorView, fromDefinition = false) {
    const p = ctx.ready(view);
    if (!p) return ctx.noServer(view);
    if (p.client.serverCapabilities && !p.client.serverCapabilities.referencesProvider)
      return host.say(i18n.t("code:lsp.cant.references"));
    const uri = p.uri,
      pos = p.toPosition(view.state.selection.main.head),
      { name, nothing, off } = about(view, "references");
    if (off && nothing) return host.say(nothing);
    p.client.sync();
    const fill = peekOpen(view, "reference");
    p.client
      .request<lsp.ReferenceParams, lsp.Location[] | null>("textDocument/references", {
        textDocument: { uri },
        position: pos,
        context: { includeDeclaration: true },
      })
      .then(
        (r) =>
          !r?.length
            ? fill(nothing || i18n.t("code:lsp.found.noReferences", { name }))
            : // (A string's "references" are the string itself.)
              r.length === 1 && covers(r[0], uri, pos)
              ? fill(
                  nothing ||
                    (fromDefinition
                      ? i18n.t("code:lsp.found.unused", { name })
                      : i18n.t("code:lsp.found.onlyHere", { name })),
                )
              : choose(view, r, "reference", fill),
        (e) => fill(i18n.t("code:lsp.found.referencesError", { error: e?.message || e })),
      );
  }
  return { jump, references };
}
