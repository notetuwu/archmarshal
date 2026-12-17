// A snippet's entry in the completion list (snippets-store: the person's own, the folder's, a pack's, built in),
// with what it puts in and its docs: what it is, whose it is, its code, and the other prefixes it's typed with.
import i18n from "i18next";
import { snippet, type Completion } from "@codemirror/autocomplete";
import { formatList } from "../../../i18n/format";
import { KEYWORD_PREFIXES, describe, type SnippetDef } from "../snippets/builtin";
import { preview, toTemplate } from "../snippets/parse";
import { docBox, el, metas, type Entry } from "./meta";

/** A snippet's entry. `before`: the line's text before the typed word (a prefix such as "#region" starts with what
 *  isn't part of a word: it's offered when that's typed before it). */
export function snippetEntry(s: SnippetDef, before: string): Entry | null {
  const lead = /^\W*/.exec(s.prefix)![0].length;
  if (lead && !before.endsWith(s.prefix.slice(0, lead))) return null;
  const c: Completion = {
    label: s.prefix,
    detail: describe(s),
    type: "snippet",
    apply: (view, completion, from, to) => snippet(toTemplate(s.body, view.state))(view, completion, from - lead, to),
    info: () =>
      docBox(
        el("div", "cmp-doc-title", describe(s)),
        el(
          "div",
          "cmp-doc-note",
          s.from === "pack"
            ? i18n.t("codeTools:completion.fromPack", { pack: s.pack?.title })
            : s.from === "yours"
              ? i18n.t("codeTools:completion.fromYours")
              : s.from === "folder"
                ? i18n.t("codeTools:completion.fromFolder")
                : i18n.t("codeTools:completion.fromBuiltIn"),
        ),
        el("pre", "cmp-doc-code", preview(s.body).replace(/\t/g, "  ")),
        s.prefixes && s.prefixes.length > 1
          ? el(
              "div",
              "cmp-doc-note",
              i18n.t("codeTools:completion.alsoTyped", {
                prefixes: formatList(
                  s.prefixes.filter((p) => p !== s.prefix),
                  "unit",
                ),
              }),
            )
          : null,
      ),
  };
  metas.set(c, {
    kind: "snippet",
    tag:
      s.from === "pack"
        ? s.pack?.title || i18n.t("codeTools:completion.snippetTag")
        : i18n.t("codeTools:completion.snippetTag"),
  });
  return {
    c,
    filter: s.prefix,
    lower: s.prefix.toLowerCase(),
    sort: "",
    group: 1,
    back: lead,
    keyword: s.from === "built-in" && KEYWORD_PREFIXES.has(s.prefix),
    ...(s.from === "yours" || s.from === "folder"
      ? { whose: 0 as const }
      : s.from === "pack"
        ? { whose: 1 as const }
        : {}),
  };
}
