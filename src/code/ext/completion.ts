// Completion as you type: one list from the file's language server (when it has one), the snippets for its language
// (snippets-store.ts) and, where no server answers, what the editor's own language knows (CSS properties and values,
// HTML tags, Python's names) and the words of the file. The list is filtered and put in order
// here rather than by CodeMirror: what starts with what was typed comes first (the same capitals before others),
// then names whose parts start with it ("gEBI" finds getElementById), then the rest; within that the server's own
// order holds. Each entry has a glyph for its kind, the letters that matched marked, its type at the right, and its
// docs in a panel beside the list (asked for when the entry is chosen: completionItem/resolve). A server's snippets
// get tab stops, and what an entry brings along (the import of a name from another file) goes in when it's picked.
import i18n from "i18next";
import { formatList } from "../../i18n/format";
import {
  CharCategory,
  EditorState as State,
  Prec,
  StateEffect,
  StateField,
  type ChangeDesc,
  type ChangeSpec,
  type EditorState,
  type Extension,
  type Text,
  type TransactionSpec,
} from "@codemirror/state";
import { keymap, showTooltip, type EditorView } from "@codemirror/view";
import { ensureSyntaxTree, language, syntaxTree, type Language } from "@codemirror/language";
import {
  CompletionContext as Context,
  acceptCompletion,
  autocompletion,
  closeCompletion,
  completeFromList,
  completionStatus,
  hasNextSnippetField,
  hasPrevSnippetField,
  insertCompletionText,
  pickedCompletion,
  snippet,
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
} from "@codemirror/autocomplete";
import { LSPPlugin, type LSPClientExtension } from "@codemirror/lsp-client";
import { showSignatureHelp } from "./hover-signature";
import type * as lsp from "vscode-languageserver-protocol";
import { fileOf, hostOf } from "./shared";
import { KEYWORD_PREFIXES, describe, languageOf, type SnippetDef } from "./snippets-builtin";
import { preview, toTemplate } from "./snippets-parse";
import { snippetsFor } from "./snippets-store";

// ---- Kinds: the glyph and the name of each ----
/** The protocol's kinds, by number. */
const KINDS = [
  "text",
  "text",
  "method",
  "function",
  "constructor",
  "field",
  "variable",
  "class",
  "interface",
  "module",
  "property",
  "unit",
  "value",
  "enum",
  "keyword",
  "snippet",
  "color",
  "file",
  "reference",
  "folder",
  "enumMember",
  "constant",
  "struct",
  "event",
  "operator",
  "type",
];
/** Each kind's name (a key of the codeTools texts), as the icon's tooltip. */
const KIND_NAMES: Record<string, string> = {
  text: "completion.kind.text",
  method: "completion.kind.method",
  function: "completion.kind.function",
  constructor: "completion.kind.constructor",
  field: "completion.kind.field",
  variable: "completion.kind.variable",
  class: "completion.kind.class",
  interface: "completion.kind.interface",
  module: "completion.kind.module",
  property: "completion.kind.property",
  unit: "completion.kind.unit",
  value: "completion.kind.value",
  enum: "completion.kind.enum",
  keyword: "completion.kind.keyword",
  snippet: "completion.kind.snippet",
  color: "completion.kind.color",
  file: "completion.kind.file",
  reference: "completion.kind.reference",
  folder: "completion.kind.folder",
  enumMember: "completion.kind.enumMember",
  constant: "completion.kind.constant",
  struct: "completion.kind.struct",
  event: "completion.kind.event",
  operator: "completion.kind.operator",
  type: "completion.kind.type",
};
const CUBE = '<path d="M8 1.8 13.5 4.9v6.2L8 14.2 2.5 11.1V4.9z"/><path d="M2.7 5 8 8l5.3-3M8 8v6"/>';
/** The glyphs, drawn on a 16 by 16 grid with the text's colour (completion.css gives each kind its own). */
const GLYPHS: Record<string, string> = {
  method: CUBE,
  constructor: CUBE,
  function:
    '<path d="M9.6 3.1C8 2.6 7 3.4 6.8 5L5.7 12c-.2 1.3-1 1.9-2.2 1.6"/><path d="M4.4 7h4"/><path d="m10 9.2 3.3 4m0-4-3.3 4"/>',
  variable: '<path d="M5 3H3.2v10H5M11 3h1.8v10H11"/><rect x="6" y="6.4" width="4" height="3.2" rx=".6"/>',
  constant: '<rect x="2.2" y="3.5" width="11.6" height="9" rx="1.5"/><path d="M5.3 6.8h5.4M5.3 9.2h5.4"/>',
  class:
    '<rect x="5.5" y="1.8" width="5" height="3.8" rx=".8"/><rect x="1.8" y="10.4" width="5" height="3.8" rx=".8"/><rect x="9.2" y="10.4" width="5" height="3.8" rx=".8"/><path d="M8 5.6V8M4.3 10.4V8h7.4v2.4"/>',
  struct:
    '<rect x="2.5" y="2.5" width="11" height="4" rx=".8"/><rect x="2.5" y="9.5" width="11" height="4" rx=".8"/><path d="M8 6.5v3"/>',
  interface:
    '<circle cx="4" cy="8" r="2.2"/><path d="M6.2 8h3"/><circle cx="11.6" cy="8" r="2.4" fill="currentColor" stroke="none"/>',
  enum: '<path d="M3 4.2h.01M3 8h.01M3 11.8h.01" stroke-width="2"/><path d="M6.2 4.2h7M6.2 8h7M6.2 11.8h7"/>',
  enumMember:
    '<path d="M3 8h.01" stroke-width="2.2"/><path d="M6.2 8h7"/><path d="M6.2 4.2h7M6.2 11.8h7" opacity=".35"/>',
  property: '<rect x="2.2" y="5.2" width="5.6" height="5.6" rx="1"/><path d="M7.8 8h6"/>',
  field: '<rect x="2.5" y="4" width="11" height="8" rx="1.2"/><path d="M5.8 4v8"/>',
  keyword: '<rect x="1.8" y="4.2" width="12.4" height="7.6" rx="1.4"/><path d="M4.6 8h1.6M8 8h3.4"/>',
  snippet:
    '<path d="M3 9.5V3.2c0-.4.3-.7.7-.7h8.6c.4 0 .7.3.7.7v6.3"/><path d="M3 12.8h.01M6.3 12.8h.01M9.7 12.8h.01M13 12.8h.01" stroke-width="1.8"/>',
  module: '<path d="M8 2.5 14 5.6 8 8.7 2 5.6z"/><path d="m2 9.4 6 3.1 6-3.1"/>',
  type: '<rect x="2.2" y="2.2" width="11.6" height="11.6" rx="1.6"/><path d="M5.4 5.6h5.2M8 5.6v5.2"/>',
  text: '<path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h6.5"/>',
  file: '<path d="M9 1.8H4.6c-.6 0-1 .4-1 1v10.4c0 .6.4 1 1 1h6.8c.6 0 1-.4 1-1V5.2z"/><path d="M9 1.8v3.4h3.4"/>',
  folder: '<path d="M1.8 12V4c0-.6.4-1 1-1h3l1.5 1.8h5.9c.6 0 1 .4 1 1V12c0 .6-.4 1-1 1H2.8c-.6 0-1-.4-1-1z"/>',
  color: '<circle cx="8" cy="8" r="5.5"/><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" stroke="none"/>',
  value: '<path d="M6 2.5 4.6 13.5M11.4 2.5 10 13.5M2.6 6h11M2.2 10h11"/>',
  event: '<path d="M9 1.8 3.5 9H8l-1 5.2L12.5 7H8z"/>',
  operator: '<path d="M2.5 5h5M5 2.5v5M9 11.5h4.5M3.5 13.5l9-11"/>',
  reference: '<path d="M3 13 12.5 3.5M6.5 3.5h6v6"/>',
};
GLYPHS.unit = GLYPHS.value;
/** A kind's glyph (the inside of a 16 by 16 SVG) and its name, for the other lists of names (the breadcrumbs). */
export const kindGlyph = (kind: string) => ({ svg: GLYPHS[kind] || GLYPHS.text, name: KIND_NAMES[kind] || "" });

// ---- What the list knows about an entry beyond what CodeMirror shows ----
interface Meta {
  kind: string;
  /** Written right after the name, quieter (a function's parameters). */
  sig?: string;
  /** A small label at the end ("snippet"). */
  tag?: string;
  /** Not to be used anymore: struck through. */
  old?: boolean;
}
const metas = new WeakMap<Completion, Meta>();
/** Where in an entry's name what was typed was found (pairs of from and to). */
const marks = new WeakMap<Completion, readonly number[]>();

interface Entry {
  c: Completion;
  /** What the typed text is held against, and the same in small letters. */
  filter: string;
  lower: string;
  /** Its place among others that match as well: the server's own order. */
  sort: string;
  /** From the server, a snippet, or a word of the file. */
  group: 0 | 1 | 2;
  /** Whose snippet it is: 0 the person's own (or the folder's), 1 a pack's. They come before everything else. */
  whose?: 0 | 1;
  /** How far before the list's start this entry's own text starts (a server may replace more than the word). */
  back: number;
  /** A snippet for a statement ("function", "for", "def"): first among those that fit as well, its keyword under it. */
  keyword?: boolean;
}
/** What was asked for once and is filtered again as more is typed. */
interface Base {
  entries: Entry[];
  /** Nothing before here may change while the list is up. */ safe: number;
  /** The server has more than it sent. */ partial: boolean;
}

// ---- Matching what was typed ----
const TIER = { exact: 0, exactAny: 1, prefix: 2, prefixAny: 3, parts: 4, inside: 5, loose: 6 };
const isStart = (text: string, i: number) => {
  if (i === 0) return true;
  const c = text[i],
    p = text[i - 1];
  return /[\s_\-./:$#@<("']/.test(p)
    ? !/[\s_\-./:]/.test(c)
    : (c !== c.toLowerCase() && p === p.toLowerCase()) || (/\d/.test(c) !== /\d/.test(p) && /[\p{L}\d]/u.test(c));
};
/** The typed letters at the starts of a name's parts, in order ("gebi" in getElementById), each start taking as many
 *  letters as go on from it. */
function byParts(q: string, text: string, lower: string): number[] | null {
  const out: number[] = [];
  let steps = 0;
  const go = (qi: number, from: number): boolean => {
    if (qi === q.length) return true;
    for (let i = from; i < text.length; i++) {
      if (lower[i] !== q[qi] || !isStart(text, i) || ++steps > 400) continue;
      let run = 1;
      while (qi + run < q.length && i + run < text.length && lower[i + run] === q[qi + run]) run++;
      for (; run >= 1; run--) {
        out.push(i, i + run);
        if (go(qi + run, i + run)) return true;
        out.length -= 2;
      }
    }
    return false;
  };
  return go(0, 0) ? out : null;
}
/** How well a name fits what was typed (null: not at all), and where. `ql` is `q` in small letters. */
function fit(q: string, ql: string, text: string, lower: string): { tier: number; at: number[] } | null {
  if (!q) return { tier: TIER.prefix, at: [] };
  if (lower.length < ql.length) return null;
  if (lower.startsWith(ql)) {
    const same = text.startsWith(q),
      whole = text.length === q.length;
    return {
      tier: whole ? (same ? TIER.exact : TIER.exactAny) : same ? TIER.prefix : TIER.prefixAny,
      at: [0, q.length],
    };
  }
  // One letter only finds what starts with it.
  if (ql.length < 2) return null;
  // (A quick look first: every typed letter is there, in order.)
  let j = 0;
  for (let i = 0; i < lower.length && j < ql.length; i++) if (lower[i] === ql[j]) j++;
  if (j < ql.length) return null;
  const parts = byParts(ql, text, lower);
  if (parts) return { tier: TIER.parts, at: parts };
  const k = lower.indexOf(ql);
  if (k >= 0) return { tier: TIER.inside, at: [k, k + ql.length] };
  // Letters spread over the name: only when it starts with the first of them.
  if (lower[0] !== ql[0] || ql.length < 3) return null;
  const at: number[] = [];
  j = 0;
  for (let i = 0; i < lower.length && j < ql.length; i++)
    if (lower[i] === ql[j]) {
      if (at.length && at[at.length - 1] === i) at[at.length - 1] = i + 1;
      else at.push(i, i + 1);
      j++;
    }
  return { tier: TIER.loose, at };
}

const MAX_SHOWN = 3000;
/** The list for what's typed now, from what was asked for. */
function build(base: Base, from: number, to: number, state: EditorState): CompletionResult {
  const typed = state.sliceDoc(from, to),
    tl = typed.toLowerCase();
  const found: { e: Entry; tier: number }[] = [];
  let good = 0;
  for (const e of base.entries) {
    const q = e.back ? state.sliceDoc(from - e.back, to) : typed,
      ql = e.back ? q.toLowerCase() : tl;
    const m = fit(q, ql, e.filter, e.lower);
    if (!m) continue;
    // (The marks are on the name that's shown: where it isn't what's matched against, it's looked at by itself.)
    const shown = e.c.displayLabel ?? e.c.label;
    marks.set(e.c, shown === e.filter ? m.at : (fit(typed, tl, shown, shown.toLowerCase())?.at ?? []));
    // (A snippet is found by how its prefix starts, not by letters somewhere in it.)
    if (e.group === 1 && m.tier > TIER.parts) continue;
    if (m.tier < TIER.loose) good++;
    found.push({ e, tier: m.tier });
  }
  // Names that only have the typed letters somewhere in them are offered when nothing fits better.
  const list = good ? found.filter((x) => x.tier < TIER.loose) : found;
  // Among those that fit equally well: the server's in its own order, then the snippets, then the file's words, each
  // from A to Z. Two exceptions put a snippet first: one that is exactly what was typed, and one for a statement
  // whose keyword the list has as well ("fun" offers "function" the snippet, then "function" the keyword right under
  // it, as the person expects the whole shape: VS Code has them the other way round).
  const keywords = new Map<string, { e: Entry; tier: number }>();
  for (const x of list)
    if (x.e.group === 0 && metas.get(x.e.c)?.kind === "keyword" && !keywords.has(x.e.lower)) keywords.set(x.e.lower, x);
  const twinned = new Set<{ e: Entry; tier: number }>();
  const first = (x: { e: Entry; tier: number }) =>
    x.e.group === 1 && (x.tier <= TIER.exactAny || x.e.keyword || keywords.has(x.e.lower));
  const rank = (x: { e: Entry; tier: number }) => (first(x) ? -1 : x.e.group);
  // Before all of that, whatever fits: the person's own snippets (and the folder's) first, then those of the packs
  // they installed, then everything else.
  const whose = (x: { e: Entry }) => x.e.whose ?? 2;
  list.sort(
    (a, b) =>
      whose(a) - whose(b) ||
      a.tier - b.tier ||
      rank(a) - rank(b) ||
      (a.e.sort < b.e.sort ? -1 : a.e.sort > b.e.sort ? 1 : 0) ||
      (a.e.lower < b.e.lower ? -1 : a.e.lower > b.e.lower ? 1 : 0) ||
      (a.e.filter < b.e.filter ? -1 : a.e.filter > b.e.filter ? 1 : 0),
  );
  // (The keyword goes right under its snippet: under the first one, when several have its prefix.)
  for (const x of list) {
    const k = x.e.group === 1 && first(x) ? keywords.get(x.e.lower) : undefined;
    if (k) twinned.add(k);
  }
  const ordered: typeof list = [],
    placed = new Set<{ e: Entry; tier: number }>();
  for (const x of list) {
    if (twinned.has(x)) continue;
    ordered.push(x);
    const k = x.e.group === 1 ? keywords.get(x.e.lower) : undefined;
    if (k && twinned.has(k) && !placed.has(k)) {
      ordered.push(k);
      placed.add(k);
    }
  }
  const result: CompletionResult & { base: Base } = {
    from,
    to,
    base,
    filter: false,
    options: ordered.slice(0, MAX_SHOWN).map((x) => x.e.c),
    getMatch: (c) => marks.get(c) || [],
    // More typed (or taken back): the same entries, filtered again, unless the server held some back.
    update(_cur, from, to, cx) {
      if (base.partial || from < base.safe || !wordOnly(cx.state, from, to)) return null;
      return build(base, from, to, cx.state);
    },
    // What entries bring along is placed by where things were when they were asked for: the list ends when
    // something before that changes.
    map(cur, changes: ChangeDesc) {
      let ok = true;
      changes.iterChangedRanges((a) => {
        if (a < base.safe) ok = false;
      });
      return ok ? cur : null;
    },
  };
  return result;
}
function wordOnly(state: EditorState, from: number, to: number) {
  const cat = state.charCategorizer(to),
    text = state.sliceDoc(from, to);
  for (const ch of text) if (cat(ch) !== CharCategory.Word) return false;
  return true;
}

// ---- The docs panel ----
function docBox(...parts: (Node | null)[]) {
  const box = document.createElement("div");
  box.className = "cmp-doc";
  for (const p of parts) if (p) box.append(p);
  return box.childNodes.length ? box : null;
}
function el(tag: string, cls: string, text?: string) {
  const n = document.createElement(tag);
  n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

// ---- Snippets ----
/** A snippet's entry. `before`: the line's text before the typed word (a prefix such as "#region" starts with what
 *  isn't part of a word: it's offered when that's typed before it). */
function snippetEntry(s: SnippetDef, before: string): Entry | null {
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

// ---- The words of the file ----
const WORDS_AROUND = 200_000,
  MAX_WORDS = 4000;
function words(state: EditorState, from: number, to: number, dash: boolean): string[] {
  const re = dash ? /[\p{L}_$][\p{L}\p{N}_$-]{2,}/gu : /[\p{L}_$][\p{L}\p{N}_$]{2,}/gu;
  const out = new Set<string>();
  // (Nearest first, so in a very long file what's around the cursor is what's offered.)
  for (const text of [
    state.sliceDoc(Math.max(0, from - WORDS_AROUND), from),
    state.sliceDoc(to, Math.min(state.doc.length, to + WORDS_AROUND)),
  ]) {
    for (const m of text.matchAll(re)) {
      out.add(m[0]);
      if (out.size >= MAX_WORDS) return [...out];
    }
  }
  return [...out];
}
function wordEntry(w: string): Entry {
  const c: Completion = { label: w, type: "text" };
  metas.set(c, { kind: "text" });
  return { c, filter: w, lower: w.toLowerCase(), sort: "", group: 2, back: 0 };
}

// ---- What the editor's own language knows (CSS properties, HTML tags, Python's names), where no server answers ----
const LANG_KINDS: Record<string, string> = { namespace: "module", type: "type", tag: "keyword", attribute: "property" };
/** CSS's values, as its own source offers them where it can tell a value is wanted. */
const cssValues = new WeakMap<CompletionSource, readonly Completion[]>();
function valuesOf(src: CompletionSource, lang: Language): readonly Completion[] {
  let got = cssValues.get(src);
  if (!got) {
    const scratch = State.create({ doc: "a{x:a;}", extensions: lang.extension });
    ensureSyntaxTree(scratch, scratch.doc.length, 200);
    const r = src(new Context(scratch, 5, true));
    got = r && !(r instanceof Promise) ? r.options : [];
    cssValues.set(src, got);
  }
  return got;
}
async function fromLanguage(cx: CompletionContext, from: number): Promise<Entry[]> {
  const out: Entry[] = [];
  const line = cx.state.doc.lineAt(cx.pos),
    lang = cx.state.facet(language);
  // (CSS's own source can't always tell a value from a selector while the line isn't finished, "  display: fl" with no
  // ";" yet: inside a rule, after a property's name and its colon, it's a value.)
  const value =
    !!lang &&
    /^(css|scss|sass|less)$/.test(lang.name) &&
    /^\s+[\w-]+\s*:\s*[^;{}:]*$/.test(cx.state.sliceDoc(line.from, from));
  for (const src of cx.state.languageDataAt<CompletionSource | readonly (string | Completion)[]>(
    "autocomplete",
    cx.pos,
  )) {
    let r: CompletionResult | null = null;
    try {
      r = await (typeof src === "function" ? src : completeFromList(src))(cx);
    } catch {
      continue;
    }
    if (value && typeof src === "function" && lang && (!r || r.options[0]?.type === "property"))
      r = { from, options: valuesOf(src, lang) };
    if (!r || r.from > from || cx.aborted) continue;
    const back = from - r.from;
    for (const o of r.options) {
      // (The language's own snippets are left to ours.)
      if (o.type === "keyword" && typeof o.apply === "function") continue;
      const orig = o.apply;
      const c: Completion = {
        ...o,
        apply: (view, _c, f, t) => {
          if (typeof orig === "function") orig(view, o, f - back, t);
          else
            view.dispatch({
              ...insertCompletionText(view.state, orig ?? o.label, f - back, t),
              annotations: pickedCompletion.of(o),
            });
          // (A CSS property goes in as "display: ": its values are offered next, as VS Code does.)
          if (typeof orig === "string" && /:\s$/.test(orig)) setTimeout(() => startCompletion(view), 0);
        },
      };
      const t = (o.type || "").split(" ")[0],
        kind = LANG_KINDS[t] || (t in GLYPHS ? t : "text");
      metas.set(c, { kind });
      const filter = o.label;
      out.push({
        c,
        filter,
        lower: filter.toLowerCase(),
        sort: String(200 - (o.boost || 0)).padStart(3, "0"),
        group: 0,
        back,
      });
    }
  }
  return out;
}

// ---- The language server's entries ----
type Plugin = NonNullable<ReturnType<typeof LSPPlugin.get>>;
interface Asked {
  plugin: Plugin;
  doc: Text;
  from: number;
  to: number;
  canResolve: boolean;
}
const oneLine = (s: string | undefined) => (s || "").replace(/\s+/g, " ").trim();
const offsetIn = (doc: Text, p: lsp.Position) => {
  if (p.line >= doc.lines) return doc.length;
  const l = doc.line(p.line + 1);
  return Math.min(l.to, l.from + p.character);
};

function serverEntry(
  item: lsp.CompletionItem,
  defaults: lsp.CompletionList["itemDefaults"],
  asked: Asked,
  commit: readonly string[] | undefined,
): Entry {
  const { doc, from, to } = asked;
  const edit = item.textEdit,
    dflt = defaults?.editRange;
  const range = edit
    ? "range" in edit
      ? edit.range
      : edit.insert
    : dflt
      ? "insert" in dflt
        ? dflt.insert
        : dflt
      : null;
  const line = doc.lineAt(to);
  // Its own stretch of the line, when it isn't just the word before the cursor.
  let back = 0,
    ahead = 0;
  if (range && range.start.line === line.number - 1 && range.end.line === line.number - 1) {
    back = from - Math.min(to, line.from + range.start.character);
    ahead = Math.max(0, Math.min(line.to, line.from + range.end.character) - to);
  }
  const text = edit?.newText ?? item.textEditText ?? item.insertText ?? item.label;
  const asSnippet = (item.insertTextFormat ?? defaults?.insertTextFormat) === 2;
  const kind = KINDS[item.kind || 0] || "text";
  const old = !!item.deprecated || !!item.tags?.includes(1);
  const details = item.labelDetails;
  let resolved: Promise<lsp.CompletionItem> | null = null;
  const resolve = () =>
    (resolved ??= asked.canResolve
      ? asked.plugin.client.request<lsp.CompletionItem, lsp.CompletionItem>("completionItem/resolve", item).then(
          (r) => r || item,
          () => item,
        )
      : Promise.resolve(item));
  const show = (it: lsp.CompletionItem) => {
    const sig = it.detail && it.detail.trim() !== item.label ? el("pre", "cmp-doc-sig", it.detail.trim()) : null;
    let docs: HTMLElement | null = null;
    if (it.documentation && (typeof it.documentation === "string" ? it.documentation : it.documentation.value).trim()) {
      docs = el("div", "cmp-doc-text");
      docs.innerHTML = asked.plugin.docToHTML(it.documentation);
      // (Links in the docs open outside, not in place of the app.)
      for (const a of docs.querySelectorAll("a")) {
        a.target = "_blank";
        a.rel = "noreferrer";
      }
    }
    return docBox(old ? el("div", "cmp-doc-note", i18n.t("codeTools:completion.deprecated")) : null, sig, docs);
  };
  const c: Completion = {
    label: item.label,
    type: kind,
    detail: oneLine(details?.description ?? item.detail) || undefined,
    // (Asked for when the entry is chosen; what the list already had is shown at once when that's all there is.)
    info: () => (asked.canResolve ? resolve().then(show) : show(item)),
    apply: (view, completion, from, to) =>
      accept(view, completion, from, to, { item, asked, back, ahead, text, asSnippet }),
  };
  const chars = item.commitCharacters ?? commit;
  if (chars?.length) c.commitCharacters = chars;
  metas.set(c, { kind, sig: oneLine(details?.detail) || undefined, old });
  const filter = item.filterText || item.label;
  return {
    c,
    filter,
    lower: filter.toLowerCase(),
    sort: item.preselect ? "" : item.sortText || item.label,
    group: 0,
    back,
  };
}

interface Picked {
  item: lsp.CompletionItem;
  asked: Asked;
  back: number;
  ahead: number;
  text: string;
  asSnippet: boolean;
}
/** An entry of the server's is picked: its text goes in (a snippet with its tab stops), with what it brings along —
 *  what the list already said, or else what the server says when asked now (an import, mostly), put in once it
 *  answers. */
function accept(view: EditorView, c: Completion, from: number, to: number, p: Picked) {
  const { asked, item } = p,
    state = view.state;
  const start = Math.max(0, from - p.back),
    end = Math.min(state.doc.length, to + p.ahead);
  // What came with the list is placed as things were then: before the word nothing has changed since, and what's
  // after it has moved by as much as was typed.
  const extra: ChangeSpec[] = [];
  const moved = (o: number) => (o <= asked.from - p.back ? o : o >= asked.to ? o + (to - asked.to) : -1);
  for (const e of item.additionalTextEdits || []) {
    const a = moved(offsetIn(asked.doc, e.range.start)),
      b = moved(offsetIn(asked.doc, e.range.end));
    if (a >= 0 && b >= a && b <= state.doc.length) extra.push({ from: a, to: b, insert: e.newText });
  }
  const live = LSPPlugin.get(view),
    client = live?.client.connected ? live.client : null;
  const later = !item.additionalTextEdits && asked.canResolve && client && live!.uri === asked.plugin.uri;
  if (later) {
    // (The server gets the text as it is before the entry goes in; the places it answers with are followed from there.)
    const uri = live!.uri;
    client.sync();
    void client
      .withMapping((mapping) =>
        client.request<lsp.CompletionItem, lsp.CompletionItem | null>("completionItem/resolve", item).then((full) => {
          const edits = full?.additionalTextEdits;
          if (!edits?.length || LSPPlugin.get(view)?.uri !== uri) return;
          const changes = edits
            .map((e) => ({
              from: mapping.mapPosition(uri, e.range.start, 1),
              to: mapping.mapPosition(uri, e.range.end, -1),
              insert: e.newText,
            }))
            .filter((x) => x.to >= x.from);
          view.dispatch({ changes, userEvent: "input.complete" });
        }),
      )
      .catch(() => {
        /* it goes in without what it would have brought */
      });
  }
  if (p.asSnippet) {
    snippet(toTemplate(p.text, state))(
      {
        state,
        dispatch: (tr) =>
          view.dispatch(extra.length ? state.update(tr as unknown as TransactionSpec, { changes: extra }) : tr),
      },
      c,
      start,
      end,
    );
  } else {
    view.dispatch(
      { ...insertCompletionText(state, p.text, start, end), annotations: pickedCompletion.of(c) },
      ...(extra.length ? [{ changes: extra }] : []),
    );
  }
  // What a server wants done after its entry: only what the editor has itself.
  const cmd = item.command?.command;
  if (cmd === "editor.action.triggerSuggest") setTimeout(() => startCompletion(view), 0);
  else if (cmd === "editor.action.triggerParameterHints") setTimeout(() => showSignatureHelp(view), 0);
}

/** A server that takes longer than this is left out of the list this once. */
const SERVER_WAIT = 3000;
async function askServer(
  plugin: Plugin,
  cx: CompletionContext,
  trigger: string | null,
): Promise<lsp.CompletionList | null> {
  plugin.client.sync();
  const params: lsp.CompletionParams = {
    textDocument: { uri: plugin.uri },
    position: plugin.toPosition(cx.pos),
    context: trigger ? { triggerKind: 2, triggerCharacter: trigger } : { triggerKind: 1 },
  };
  cx.addEventListener("abort", () => plugin.client.cancelRequest(params));
  let timer = 0;
  const slow = new Promise<null>((done) => {
    timer = window.setTimeout(() => {
      plugin.client.cancelRequest(params);
      done(null);
    }, SERVER_WAIT);
  });
  try {
    const r = await Promise.race([
      plugin.client.request<lsp.CompletionParams, lsp.CompletionItem[] | lsp.CompletionList | null>(
        "textDocument/completion",
        params,
      ),
      slow,
    ]);
    return !r ? null : Array.isArray(r) ? { isIncomplete: false, items: r } : r;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ---- The source ----
async function complete(cx: CompletionContext): Promise<CompletionResult | null> {
  const { state, pos } = cx,
    path = state.facet(fileOf);
  if (!path || state.readOnly) return null;
  const line = state.doc.lineAt(pos),
    cat = state.charCategorizer(pos);
  let from = pos;
  while (from > line.from && cat(line.text[from - line.from - 1]) === CharCategory.Word) from--;
  const typed = state.sliceDoc(from, pos),
    last = pos > line.from ? line.text[pos - line.from - 1] : "";
  const plugin = cx.view ? LSPPlugin.get(cx.view) : null;
  const server =
    plugin && plugin.client.connected && plugin.client.serverCapabilities?.completionProvider ? plugin : null;
  const provider = server?.client.serverCapabilities?.completionProvider;
  const trigger = !typed && last && provider?.triggerCharacters?.includes(last) ? last : null;
  // By itself the list comes up while a name is typed (not a number), or after a letter the server asks to hear of;
  // in running text (Markdown, a file of no language) only when asked for.
  const prose = !state.facet(language) || languageOf(path) === "markdown";
  if (!cx.explicit && !trigger && (!typed || /^\d/.test(typed) || prose)) return null;
  // While a snippet's places are being filled in, the list doesn't come up by itself (VS Code's default too): what's
  // typed there is a new name, and Tab is to go on to the next place, not to take an entry. Ctrl+Space still asks.
  if (!cx.explicit && !trigger && (hasNextSnippetField(state) || hasPrevSnippetField(state))) return null;
  const node = syntaxTree(state).resolveInner(pos, -1).name;
  const quiet = /String|Comment/.test(node) && !cx.explicit;

  const got = server ? await askServer(server, cx, trigger) : null;
  if (cx.aborted) return null;
  const entries: Entry[] = [];
  const asked: Asked | null = server
    ? { plugin: server, doc: state.doc, from, to: pos, canResolve: !!provider?.resolveProvider }
    : null;
  // (A plain word that is just what's being typed, which a server may offer from the file itself, adds nothing.)
  if (got && asked)
    for (const item of got.items)
      if (!(item.kind === 1 && item.label === typed))
        entries.push(serverEntry(item, got.itemDefaults, asked, got.itemDefaults?.commitCharacters));
  const fromServer = entries.length > 0;
  if (!got && !trigger) {
    entries.push(...(await fromLanguage(cx, from)));
    if (cx.aborted) return null;
  }
  const seen = new Set(entries.map((e) => e.c.label));
  // (No snippets for a member, "a.", or a tag, "<di": there they'd be put in where they don't fit. Nor where the server
  // says nothing fits at all: a new name is being written there, a function's or a parameter's.)
  const before = line.text.slice(0, from - line.from);
  if (!quiet && !trigger && !/[.<]$/.test(before) && !(got && !got.items.length && !got.isIncomplete)) {
    const root = state.facet(hostOf)?.locate(path)?.root ?? null;
    for (const s of snippetsFor(path, root)) {
      const e = snippetEntry(s, before);
      if (e) {
        entries.push(e);
        seen.add(s.prefix);
      }
    }
  }
  if (!fromServer && !quiet && !trigger) {
    const dash = state.languageDataAt<string>("wordChars", pos).join("").includes("-");
    for (const w of words(state, from, pos, dash)) if (!seen.has(w)) entries.push(wordEntry(w));
  }
  const base: Base = {
    entries,
    safe: from - Math.max(0, ...entries.map((e) => e.back)),
    partial: !!got?.isIncomplete || (!!server && !got),
  };
  const result = entries.length ? build(base, from, pos, state) : null;
  if (result?.options.length) return result;
  if (cx.explicit && cx.view) sayNone(cx.view, pos);
  return null;
}

// ---- Asked for, and nothing to offer: a small note at the cursor says so (as VS Code's "No suggestions") ----
const noneAt = StateEffect.define<number | null>();
const noneNote = StateField.define<number | null>({
  create: () => null,
  update: (at, tr) => {
    for (const e of tr.effects) if (e.is(noneAt)) return e.value;
    return tr.docChanged || tr.selection ? null : at;
  },
  provide: (f) =>
    showTooltip.from(f, (at) =>
      at == null
        ? null
        : {
            pos: at,
            above: false,
            create: () => ({ dom: el("div", "cmp-none", i18n.t("codeTools:completion.none")) }),
          },
    ),
});
function sayNone(view: EditorView, pos: number) {
  // (Not while the list is being worked out: after it.)
  setTimeout(() => {
    if (view.state.selection.main.head !== pos || completionStatus(view.state) === "active") return;
    view.dispatch({ effects: noneAt.of(pos) });
    setTimeout(() => {
      if (view.state.field(noneNote, false) === pos) view.dispatch({ effects: noneAt.of(null) });
    }, 2500);
  }, 0);
}

/** A file's editor comes back into view (cm.ts swaps one editor's states): a list or note it had up when it was
 *  left isn't brought back with it. */
export function closeLeftovers(view: EditorView) {
  setTimeout(() => {
    if (completionStatus(view.state) !== null) closeCompletion(view);
    if (view.state.field(noneNote, false) != null) view.dispatch({ effects: noneAt.of(null) });
  }, 0);
}

// ---- How an entry is drawn ----
function glyph(c: Completion) {
  const kind = metas.get(c)?.kind || "text";
  const span = el("span", `cmp-ico k-${kind}`);
  span.title = KIND_NAMES[kind] ? i18n.t(KIND_NAMES[kind], { ns: "codeTools" }) : "";
  span.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true">${GLYPHS[kind] || GLYPHS.text}</svg>`;
  return span;
}

/** Goes into every file's editor (snippets.ts puts it there): the list, its look and its keys. Enter and the arrows
 *  are the editor's own (cm.ts); Tab takes the chosen entry too, also while a snippet is being filled in (with the list
 *  closed, Tab goes on to the snippet's next place). Escape closes the list, and only then leaves a snippet. */
export const completion: Extension = [
  autocompletion({
    override: [complete],
    icons: false,
    defaultKeymap: false,
    activateOnTypingDelay: 60,
    maxRenderedOptions: 120,
    tooltipClass: () => "cmp-pop",
    optionClass: (c) => {
      const m = metas.get(c);
      return m?.old ? "cmp-old" : m?.kind === "snippet" ? "cmp-snip" : "";
    },
    addToOptions: [
      { position: 20, render: glyph },
      {
        position: 60,
        render: (c) => {
          const sig = metas.get(c)?.sig;
          return sig ? el("span", "cmp-sig", sig) : null;
        },
      },
      {
        position: 90,
        render: (c) => {
          const tag = metas.get(c)?.tag;
          return tag ? el("span", "cmp-tag", tag) : null;
        },
      },
    ],
  }),
  noneNote,
  Prec.highest(
    keymap.of([
      // (Tab takes the entry first, then the model's suggestion (inlineAi.ts), then a snippet's next place, then indents.)
      { key: "Tab", run: acceptCompletion },
      // (Escape with the list up only closes the list: a snippet being filled in goes on, as in VS Code.)
      { key: "Escape", run: (view) => completionStatus(view.state) !== null && closeCompletion(view) },
      {
        key: "Escape",
        run: (view) => view.state.field(noneNote, false) != null && (view.dispatch({ effects: noneAt.of(null) }), true),
      },
    ]),
  ),
];

/** Goes to a file's language server with its connection (lsp.ts): what the list can take from it, beyond what the
 *  client says by itself (snippets, Markdown docs). The list itself is `completion` above, there with or without a
 *  server. (Only what the client doesn't already say is named here: it merges lists into something that isn't one.) */
export const lspCompletion: LSPClientExtension = {
  clientCapabilities: {
    textDocument: {
      completion: {
        completionItem: {
          deprecatedSupport: true,
          preselectSupport: true,
          labelDetailsSupport: true,
          commitCharactersSupport: true,
          tagSupport: { valueSet: [1] },
          resolveSupport: { properties: ["documentation", "detail", "additionalTextEdits"] },
        },
      },
    },
  },
  editorExtension: [],
};
