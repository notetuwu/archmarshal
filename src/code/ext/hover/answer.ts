// The language server's part of the hover box, drawn: what the name is (with − and + for the types' verbosity, and
// Copy), its doc comment as Markdown, then the comment's tags one under the other.
import i18n from "i18next";
import { EditorView } from "@codemirror/view";
import { language } from "@codemirror/language";
import { LSPPlugin } from "@codemirror/lsp-client";
import { hostOf } from "../shared";
import { el, icon } from "./dom";
import { codeBlock, isTs, paint, paintDecl, type MdHost } from "./md-code";
import { markdown, plainText } from "./markdown";
import { partsOf, type Hover } from "./parts";

/** What the server's part of a box can do besides showing: go to another verbosity level. */
export interface Levels {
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
export function answer(view: EditorView, hover: Hover, levels?: Levels): HTMLElement[] {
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
