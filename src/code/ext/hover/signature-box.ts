// The parameters' box (signature help), drawn: the function as code with the parameter the cursor is in marked, its
// doc, and the way through a function's several forms. Also the state that says what it shows (signature.ts asks).
import i18n from "i18next";
import { StateEffect, StateField } from "@codemirror/state";
import { EditorView, showTooltip, type Tooltip } from "@codemirror/view";
import { language } from "@codemirror/language";
import type * as lsp from "vscode-languageserver-protocol";
import { el, icon } from "./dom";
import { paintDecl, type Mark, type MdHost } from "./md-code";
import { markdown, plainText } from "./markdown";

export interface Shown {
  data: lsp.SignatureHelp;
  active: number;
  pos: number;
}
export const setShown = StateEffect.define<Shown | null>();
export const shownField = StateField.define<(Shown & { tooltip: Tooltip }) | null>({
  create: () => null,
  update(sig, tr) {
    for (const e of tr.effects) if (e.is(setShown)) return e.value && { ...e.value, tooltip: tooltipOf(e.value) };
    if (sig && tr.docChanged) {
      const pos = tr.changes.mapPos(sig.pos);
      return { ...sig, pos, tooltip: { ...sig.tooltip, pos } };
    }
    return sig;
  },
  provide: (f) => showTooltip.from(f, (sig) => sig && sig.tooltip),
});
const tooltipOf = (s: Shown): Tooltip => ({ pos: s.pos, above: true, create: (view) => ({ dom: draw(view, s) }) });

const CHEVRON_UP = "m18 15-6-6-6 6",
  CHEVRON_DOWN = "m6 9 6 6 6-6";

const docOf = (host: MdHost, into: HTMLElement, doc: string | lsp.MarkupContent | undefined) => {
  if (!doc) return false;
  const text = typeof doc === "string" ? doc : doc.value;
  if (!text.trim()) return false;
  if (typeof doc !== "string" && doc.kind === "markdown") markdown(host, into, text);
  else plainText(into, text);
  return true;
};

function draw(view: EditorView, s: Shown): HTMLElement {
  const { data, active } = s,
    sig = data.signatures[active],
    n = data.signatures.length;
  const host: MdHost = { state: view.state, openFile: () => {} };
  const dom = el("div", "cs-sig");
  const top = dom.appendChild(el("div", "cs-sig-top"));
  // The parameter the cursor is in: where it is in the function's text (the server says the place, or its words).
  const at = sig.activeParameter ?? data.activeParameter,
    param = at != null && sig.parameters ? sig.parameters[at] : undefined;
  let mark: Mark | undefined;
  if (param && Array.isArray(param.label)) mark = { from: param.label[0], to: param.label[1], cls: "cs-sig-active" };
  else if (param && typeof param.label === "string" && param.label) {
    // (Looked for after the parameters before it, so "a" isn't found inside an earlier "data".)
    let from = sig.label.indexOf("(") + 1;
    for (let i = 0; i < at!; i++) {
      const l = sig.parameters![i].label,
        k = typeof l === "string" ? sig.label.indexOf(l, from) : -1;
      if (k >= 0) from = k + (l as string).length;
    }
    const found = sig.label.indexOf(param.label, from);
    if (found >= 0) mark = { from: found, to: found + param.label.length, cls: "cs-sig-active" };
  }
  paintDecl(
    top.appendChild(el("pre", "cs-sig-label")).appendChild(el("code")),
    view.state,
    sig.label,
    view.state.facet(language),
    mark,
  );
  if (n > 1) {
    // Several forms: which one this is, and the way to the others.
    const nav = top.appendChild(el("div", "cs-sig-nav"));
    const btn = (path: string, title: string, by: number) => {
      const b = nav.appendChild(el("button", "icon-btn"));
      b.type = "button";
      b.title = title;
      b.setAttribute("aria-label", title);
      b.disabled = active + by < 0 || active + by >= n;
      b.appendChild(icon(path));
      // (The editor keeps the keyboard, so the box stays.)
      b.addEventListener("mousedown", (e) => {
        e.preventDefault();
        step(view, by);
      });
    };
    btn(CHEVRON_UP, i18n.t("codeTools:hover.prevSignature"), -1);
    nav.appendChild(el("span", "cs-sig-n", i18n.t("codeTools:hover.signatureOf", { n: active + 1, total: n })));
    btn(CHEVRON_DOWN, i18n.t("codeTools:hover.nextSignature"), 1);
  }
  if (param?.documentation) {
    const row = el("div", "cs-sig-param cs-md");
    const name = typeof param.label === "string" ? param.label : sig.label.slice(param.label[0], param.label[1]);
    row.appendChild(el("code", "cs-md-c cs-sig-name", name.replace(/\??:[^]*$/, "").replace(/^\.\.\./, "") || name));
    if (docOf(host, row.appendChild(el("div", "cs-sig-param-doc")), param.documentation)) dom.appendChild(row);
  }
  const doc = el("div", "cs-sig-doc cs-md");
  if (docOf(host, doc, sig.documentation)) dom.appendChild(doc);
  return dom;
}

/** To another form of the function (-1: the one before, 1: the next). `round`: past the last is the first again (the
 *  keys, as in VS Code; the arrows stop at the ends). */
export function step(view: EditorView, by: number, round = false) {
  const s = view.state.field(shownField, false),
    n = s ? s.data.signatures.length : 0;
  if (!s || n < 2) return false;
  let to = s.active + by;
  if (to < 0 || to >= n) {
    if (!round) return false;
    to = (to + n) % n;
  }
  view.dispatch({ effects: setShown.of({ data: s.data, active: to, pos: s.pos }) });
  return true;
}
