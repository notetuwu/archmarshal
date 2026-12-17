// What shows when the pointer rests on a name (about a third of a second), as in VS Code, in one box: the problems at
// that place (each with its severity's colour and where it's from: "ts 2304"), then what the name is as code in the
// editor's colours, then its doc comment as Markdown (paragraphs, lists, code, links), then the comment's tags
// (@param, @returns, @deprecated, @example…) one under the other. The language server is asked (textDocument/hover:
// TypeScript's answers in Markdown, the declaration in a ```typescript block, then the comment, each tag as
// "*@param* `name` — text"); the problems are the ones already in the editor (@codemirror/lint), whose own box is
// turned off so there's never a second one. The box keeps to a size and scrolls by itself, stays while the pointer
// goes into it, sits above the name (below when there's no room), and goes when something is typed.
// Beside what the name is, as VS Code has them: − and + at its left ask TypeScript to write the types in it shorter or
// spelled out further (its "verbosity level": the server says when it can go further, and is told the client can ask,
// by the capability below), and Copy at its right.
// "Show what's under the cursor" (Ctrl+K Ctrl+I) shows the same at the cursor, for the keyboard; pressed again, it
// goes into the box (to scroll it, or − and + by their keys).
// The parameters of a call are in hover-signature.ts, the Markdown in hover-md.ts, the look in ../css/hover.css.
import i18n from "i18next";
import { Prec, StateEffect, StateField, type Extension } from "@codemirror/state";
import { EditorView, hoverTooltip, keymap, showTooltip, type Command, type Tooltip } from "@codemirror/view";
import { forEachDiagnostic, linter, type Diagnostic } from "@codemirror/lint";
import { language } from "@codemirror/language";
import { completionStatus } from "@codemirror/autocomplete";
import { LSPPlugin, type LSPClientExtension } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";
import { setEditorCommands } from "../../commands";
import { hostOf } from "./shared";
import { codeBlock, isTs, markdown, paint, paintDecl, plainText, type MdHost } from "./hover-md";
import { icon, lspSignature } from "./hover-signature";

export { showSignatureHelp } from "./hover-signature";

/** How long the pointer rests on a name before its box shows. */
const REST_MS = 300;

/** A hover as TypeScript 7 answers it: whether it can write the types in it out further (VS Code's +). */
type Hover = lsp.Hover & { canIncreaseVerbosity?: boolean };
/** What the server's part of a box can do besides showing: go to another verbosity level. */
interface Levels {
  level: number;
  more: boolean;
  change(by: number): void;
}
// (Lucide ZoomIn and ZoomOut: more of the type, or less. Plus and Minus mean adding and taking away.)
const MORE = ["M3 11a8 8 0 1 0 16 0a8 8 0 1 0-16 0", "m21 21-4.35-4.35", "M11 8v6", "M8 11h6"],
  LESS = ["M3 11a8 8 0 1 0 16 0a8 8 0 1 0-16 0", "m21 21-4.35-4.35", "M8 11h6"],
  CHECK = ["M20 6 9 17l-5-5"];
const COPY = [
  "M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z",
  "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2",
];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

// ---- What the server said, taken apart ----
interface Parts {
  code: { text: string; lang: string }[];
  doc: string;
  tags: { tag: string; name: string; text: string }[];
  plain: boolean;
}
const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^\s`{]*)[^`]*$/;

function partsOf(c: lsp.Hover["contents"]): Parts {
  const out: Parts = { code: [], doc: "", tags: [], plain: false };
  const docs: string[] = [];
  for (const one of Array.isArray(c) ? c : [c]) {
    if (typeof one === "string") docs.push(one);
    else if ("language" in one) out.code.push({ text: one.value, lang: one.language });
    else if (one.kind === "plaintext") {
      out.plain = true;
      docs.push(one.value);
    } else docs.push(one.value);
  }
  const lines = docs.join("\n\n").replace(/\r\n?/g, "\n").split("\n");
  if (out.plain) {
    out.doc = lines.join("\n").trim();
    return out;
  }
  // The blocks of code it begins with are what the name is (a server may give the module first, then the declaration).
  let i = 0;
  for (;;) {
    while (i < lines.length && !lines[i].trim()) i++;
    const open = i < lines.length ? FENCE.exec(lines[i]) : null;
    if (!open) break;
    const close = new RegExp(`^ {0,3}${open[1][0]}{${open[1].length},}\\s*$`),
      body: string[] = [];
    for (i++; i < lines.length && !close.test(lines[i]); i++) body.push(lines[i]);
    i++;
    if (body.join("").trim()) out.code.push({ text: body.join("\n").replace(/\s+$/, ""), lang: open[2] });
  }
  // (A rule a server draws between the declaration and the comment: the box has its own line there.)
  while (i < lines.length && (!lines[i].trim() || /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(lines[i]))) i++;
  // The comment, then its tags: each begins a paragraph with "*@name*" and runs to the next (code blocks left whole).
  const doc: string[] = [];
  let tag: Parts["tags"][number] | null = null,
    fence: RegExp | null = null;
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (fence) {
      if (fence.test(l)) fence = null;
    } else {
      const f = FENCE.exec(l),
        t = f ? null : /^\*@([\w-]+)\*(?: `([^`]+)`)?(?:\s+[—–-]\s?|\s+|$)(.*)$/.exec(l);
      if (f) fence = new RegExp(`^ {0,3}${f[1][0]}{${f[1].length},}\\s*$`);
      else if (t) {
        out.tags.push((tag = { tag: t[1], name: t[2] || "", text: t[3] }));
        continue;
      }
    }
    if (tag) tag.text += `\n${l}`;
    else doc.push(l);
  }
  out.doc = doc.join("\n").trim();
  return out;
}

// ---- Drawn ----
/** What a name is, as TypeScript writes it: "(method) Ledger.add(p: Parcel): void (+1 overload)". The kind in
 *  brackets and the count of other forms are quiet; a member's owner is coloured as a type; the rest as code. */
function declaration(view: EditorView, text: string, lang: string): HTMLElement {
  const own = view.state.facet(language);
  const kind =
    isTs(own) && (!lang || /^(typescript|ts|tsx|typescriptreact|javascript|js|jsx|javascriptreact)$/i.test(lang))
      ? /^\(([a-z][a-z ]*)\) /.exec(text)
      : null;
  if (!kind && !(isTs(own) && !/\n/.test(text)))
    return codeBlock({ state: view.state, openFile: () => {} }, text, lang);
  const pre = el("pre", "cs-md-code"),
    code = pre.appendChild(el("code"));
  let rest = text;
  if (kind) {
    code.appendChild(el("span", "cs-hover-kind", kind[0]));
    rest = rest.slice(kind[0].length);
  }
  const more = /\s\(\+\d+ overloads?\)$/.exec(rest);
  if (more) rest = rest.slice(0, more.index);
  const owner =
    kind && /^(property|method|getter|setter|accessor|enum member)$/.test(kind[1])
      ? /^(?:[\w$]+(?:<[^()]*?>)?\.)+(?=[\w$#[])/.exec(rest)
      : null;
  if (owner) {
    const o = owner[0].slice(0, -1);
    paint(code, view.state, `let x: ${o}`, own, 7);
    code.appendChild(document.createTextNode("."));
    rest = rest.slice(owner[0].length);
  }
  paintDecl(code, view.state, rest, own);
  if (more) code.appendChild(el("span", "cs-hover-kind", more[0]));
  return pre;
}

/** Opens a place a doc comment links to ("file:///c:/x/lib.ts#42,17": the line and the column, from 1). */
function openFile(view: EditorView, href: string) {
  const plugin = LSPPlugin.get(view),
    [uri, at = ""] = href.split("#");
  if (!plugin) return;
  void plugin.client.workspace.displayFile(uri).then(
    (target) => {
      if (!target) return;
      const m = /^L?(\d+)(?:[,:]C?(\d+))?/i.exec(at),
        doc = target.state.doc;
      if (m) {
        const line = doc.line(Math.max(1, Math.min(doc.lines, Number(m[1])))),
          pos = Math.min(line.to, line.from + Math.max(0, Number(m[2] || 1) - 1));
        target.dispatch({
          selection: { anchor: pos },
          effects: EditorView.scrollIntoView(pos, { y: "center" }),
          userEvent: "select.definition",
        });
      }
      target.focus();
    },
    () => {},
  );
}

/** A small button in the box. It never takes the keyboard from the editor when clicked. */
function button(paths: string[], title: string, run: () => void, disabled = false): HTMLButtonElement {
  const b = el("button", "icon-btn");
  b.type = "button";
  b.title = title;
  b.setAttribute("aria-label", title);
  b.disabled = disabled;
  b.appendChild(icon(...paths));
  b.addEventListener("mousedown", (e) => e.preventDefault());
  b.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    run();
  });
  return b;
}

/** Puts the declaration on the clipboard; the button shows a tick for a moment. */
function copy(view: EditorView, b: HTMLButtonElement, text: string) {
  void navigator.clipboard.writeText(text).then(
    () => {
      b.replaceChildren(icon(...CHECK));
      b.title = i18n.t("common:actions.copied");
      setTimeout(() => {
        b.replaceChildren(icon(...COPY));
        b.title = i18n.t("codeTools:hover.copy");
      }, 1500);
    },
    (e) => view.state.facet(hostOf)?.say(i18n.t("codeTools:hover.copyError", { error: e?.message || String(e) })),
  );
}

/** The server's part of the box; empty when it said nothing worth showing. */
function answer(view: EditorView, hover: Hover, levels?: Levels): HTMLElement[] {
  const p = partsOf(hover.contents),
    host: MdHost = { state: view.state, openFile: (href) => openFile(view, href) };
  const out: HTMLElement[] = [];
  if (p.code.length) {
    const sig = el("div", "cs-hover-part cs-hover-sig");
    // − and + only where TypeScript can write it another way (it says so), as VS Code has them.
    if (levels && (levels.more || levels.level > 0)) {
      const side = sig.appendChild(el("div", "cs-hover-levels"));
      side.append(
        button(MORE, i18n.t("codeTools:hover.expandTypes"), () => levels.change(1), !levels.more),
        button(LESS, i18n.t("codeTools:hover.collapseTypes"), () => levels.change(-1), levels.level <= 0),
      );
    }
    const code = sig.appendChild(el("div", "cs-hover-decl"));
    for (const c of p.code) code.appendChild(declaration(view, c.text, c.lang));
    const b: HTMLButtonElement = sig.appendChild(
      button(COPY, i18n.t("codeTools:hover.copy"), () => copy(view, b, p.code.map((c) => c.text).join("\n\n"))),
    );
    b.classList.add("cs-hover-copy");
    out.push(sig);
  }
  if (p.doc) {
    const doc = el("div", "cs-hover-part cs-hover-doc cs-md");
    if (p.plain) plainText(doc, p.doc);
    else markdown(host, doc, p.doc);
    if (doc.childNodes.length) out.push(doc);
  }
  if (p.tags.length) {
    const tags = el("div", "cs-hover-part cs-hover-tags");
    for (const t of p.tags) {
      tags.appendChild(el("span", `cs-hover-tag${t.tag === "deprecated" ? " warn" : ""}`, `@${t.tag}`));
      const body = tags.appendChild(el("div", "cs-hover-tag-text cs-md"));
      markdown(host, body, `${t.name ? `\`${t.name}\` ` : ""}${t.text}`.trim());
    }
    out.push(tags);
  }
  return out;
}

/** The problems at a place: the editor's own (what the language server found, or anything else that put some in). */
function problemsAt(view: EditorView, pos: number, side: number) {
  const list: { d: Diagnostic; from: number; to: number }[] = [];
  const a = pos - (side < 0 ? 1 : 0),
    b = pos + (side > 0 ? 1 : 0);
  forEachDiagnostic(view.state, (d, from, to) => {
    if (from <= b && to >= a) list.push({ d, from, to });
  });
  const rank = { error: 0, warning: 1, info: 2, hint: 3 };
  return list.sort((x, y) => rank[x.d.severity] - rank[y.d.severity]);
}
function problems(view: EditorView, list: ReturnType<typeof problemsAt>): HTMLElement {
  const box = el("div", "cs-hover-part cs-hover-problems");
  for (const { d, from, to } of list) {
    const row = box.appendChild(el("div", `cs-hover-problem ${d.severity}`));
    const text = row.appendChild(el("span", "cs-hover-problem-text"));
    if (d.renderMessage) text.appendChild(d.renderMessage(view));
    else text.textContent = d.message;
    if (d.source) row.appendChild(el("span", "cs-hover-problem-from", d.source));
    for (const act of d.actions || []) {
      const b = row.appendChild(el("button", "btn small", act.name));
      b.type = "button";
      b.addEventListener("mousedown", (e) => {
        e.preventDefault();
        act.apply(view, from, to);
      });
    }
  }
  return box;
}

/** Asks the file's server what's at a place; null when there's no server, it doesn't do this, or it has no answer. */
function ask(view: EditorView, pos: number, level = 0): Promise<Hover | null> {
  const plugin = LSPPlugin.get(view);
  if (!plugin || !plugin.client.connected || plugin.client.serverCapabilities?.hoverProvider === false)
    return Promise.resolve(null);
  try {
    plugin.client.sync();
  } catch {
    return Promise.resolve(null);
  }
  const params: lsp.HoverParams & { verbosityLevel?: number } = {
    position: plugin.toPosition(pos),
    textDocument: { uri: plugin.uri },
  };
  if (level) params.verbosityLevel = level;
  return plugin.client.request<typeof params, Hover | null>("textDocument/hover", params).then(
    (r) => (r && r.contents && (!Array.isArray(r.contents) || r.contents.length) ? r : null),
    () => null,
  );
}

/** The box for a place: the problems there at once; what the server says under them as soon as it has answered
 *  (awaited first when there's no problem to show meanwhile). */
async function boxAt(view: EditorView, pos: number, side: number): Promise<Tooltip | null> {
  // (Not over the completion list: the pointer resting on the text while typing would lay a box beside it.)
  if (completionStatus(view.state)) return null;
  // (Nor beside a line's problems opened in full (errorLens.ts), which say the same.)
  if (view.dom.querySelector(".cs-lens-tip")) return null;
  const found = problemsAt(view, pos, side),
    doc = view.state.doc;
  const asked = ask(view, pos);
  let hover: Hover | null | undefined;
  if (!found.length) {
    hover = await asked;
    if (!hover || view.state.doc !== doc || completionStatus(view.state) || view.dom.querySelector(".cs-lens-tip"))
      return null;
  }
  const plugin = LSPPlugin.get(view);
  let from = found.length ? Math.max(...found.map((f) => f.from)) : pos,
    to = found.length ? Math.min(...found.map((f) => f.to)) : pos;
  if (hover?.range && plugin) {
    try {
      from = plugin.fromPosition(hover.range.start);
      to = Math.max(from, plugin.fromPosition(hover.range.end));
    } catch {
      /* the place asked about */
    }
  }
  if (hover && !hover.range) {
    const w = view.state.wordAt(pos);
    if (w) {
      from = w.from;
      to = w.to;
    }
  }
  const len = view.state.doc.length;
  return {
    pos: Math.min(from, len),
    end: Math.min(Math.max(from, to), len),
    above: true,
    create(v) {
      const dom = el("div", "cs-hover");
      if (found.length) dom.appendChild(problems(v, found));
      // The server's part, put in again in its place when the types are asked for shorter or longer.
      let shown: HTMLElement[] = [],
        level = 0,
        more = false,
        asking = 0;
      const put = (h: Hover) => {
        more = !!h.canIncreaseVerbosity;
        const parts = answer(v, h, { level, more, change });
        if (shown.length) {
          shown[0].before(...parts);
          for (const e of shown) e.remove();
        } else dom.append(...parts);
        shown = parts;
      };
      const change = (by: number) => {
        const want = level + by;
        if (want < 0 || (by > 0 && !more)) return;
        const n = ++asking;
        void ask(v, pos, want).then((h) => {
          if (n !== asking || !h || !dom.isConnected || v.state.doc !== doc) return;
          // (The button that was pressed keeps the keyboard if it had it.)
          const had = dom.contains(document.activeElement) ? (by > 0 ? "plus" : "minus") : "";
          level = want;
          put(h);
          v.requestMeasure();
          if (had)
            (
              dom.querySelector<HTMLButtonElement>(
                `.cs-hover-levels .icon-btn:${had === "plus" ? "first" : "last"}-child:not(:disabled)`,
              ) || dom
            ).focus();
        });
      };
      // With the keyboard inside the box (pinned, Tab or the command again): + and − as the buttons.
      dom.addEventListener("keydown", (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === "+" || e.key === "=") {
          change(1);
          e.preventDefault();
        } else if (e.key === "-") {
          change(-1);
          e.preventDefault();
        }
      });
      if (hover) put(hover);
      else if (hover === undefined)
        void asked.then((h) => {
          if (!h || !dom.isConnected || v.state.doc !== doc) return;
          put(h);
          v.requestMeasure();
        });
      return { dom };
    },
  };
}

// ---- For the keyboard: the same box at the cursor ----
const setPinned = StateEffect.define<Tooltip | null>();
const pinned = StateField.define<Tooltip | null>({
  create: () => null,
  update(t, tr) {
    for (const e of tr.effects) if (e.is(setPinned)) return e.value;
    return t && (tr.docChanged || tr.selection) ? null : t;
  },
  provide: (f) => showTooltip.from(f),
});
const showHover: Command = (view) => {
  const say = (text: string) => view.state.facet(hostOf)?.say(text);
  if (view.state.field(pinned, false) === undefined) {
    say(i18n.t("codeTools:hover.noServer"));
    return true;
  }
  // Pressed again while the box shows: the keyboard goes into it.
  const open = view.state.field(pinned, false) && view.dom.querySelector<HTMLElement>(".cs-hover-pinned");
  if (open) {
    open.focus();
    return true;
  }
  const head = view.state.selection.main.head,
    doc = view.state.doc;
  void boxAt(view, head, 1).then((t) => {
    if (view.state.doc !== doc || view.state.selection.main.head !== head) return;
    if (!t) return say(i18n.t("codeTools:hover.nothing"));
    const create = t.create;
    // (The box can be scrolled with the keyboard once Tab has gone into it.)
    view.dispatch({
      effects: setPinned.of({
        ...t,
        create: (v) => {
          const made = create(v);
          made.dom.classList.add("cs-hover-pinned");
          made.dom.tabIndex = 0;
          made.dom.setAttribute("aria-label", i18n.t("codeTools:hover.aria"));
          // (Escape inside the box: it goes, and the keyboard is back in the text.)
          made.dom.addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              v.dispatch({ effects: setPinned.of(null) });
              v.focus();
            }
          });
          return made;
        },
      }),
    });
  });
  return true;
};
setEditorCommands({ "editor.hover": showHover });

/** Goes into a file's editor while its language server is connected (lsp.ts). It tells the server the client can ask
 *  for a hover's types at another verbosity level (TypeScript 7 reads this from "experimental"; without it, it never
 *  says it could spell them out further). */
const editorExtension: Extension = [
  hoverTooltip((view, pos, side) => boxAt(view, pos, side), { hoverTime: REST_MS, hideOn: (tr) => tr.docChanged }),
  // The problems are in the box above: the editor's own box for them stays away.
  linter(null, { tooltipFilter: () => [] }),
  pinned,
  Prec.highest(
    keymap.of([
      {
        key: "Escape",
        run: (view) => {
          if (!view.state.field(pinned, false)) return false;
          view.dispatch({ effects: setPinned.of(null) });
          return true;
        },
      },
    ]),
  ),
  lspSignature,
];
export const lspHover: LSPClientExtension = {
  clientCapabilities: { experimental: { hoverVerbosityLevel: true } },
  editorExtension,
};
