// The parameters of the call being typed (signature help), in a box above it: the function as code in the editor's
// colours with the parameter the cursor is in marked, what its doc comment says of that parameter, then what it says
// of the function. It opens when "(" or "," is typed (the server says which characters) or by its command, follows
// the cursor from parameter to parameter, and goes when the cursor leaves the call, on Escape, or when the editor
// loses the keyboard. A function with several forms says which one is shown ("1 of 2"): the arrows beside it, or the
// Up and Down keys (round from the last to the first), go through them. (The LSP client has one of its own, which shows the function's doc only.)
import i18n from "i18next";
import { Prec, StateEffect, StateField, type Extension } from "@codemirror/state";
import {
  EditorView,
  ViewPlugin,
  keymap,
  showTooltip,
  type Command,
  type Tooltip,
  type ViewUpdate,
} from "@codemirror/view";
import { completionStatus } from "@codemirror/autocomplete";
import { language } from "@codemirror/language";
import { LSPPlugin } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";
import { hostOf } from "./shared";
import { markdown, paintDecl, plainText, type Mark, type MdHost } from "./hover-md";

interface Shown {
  data: lsp.SignatureHelp;
  active: number;
  pos: number;
}
const setShown = StateEffect.define<Shown | null>();
const shownField = StateField.define<(Shown & { tooltip: Tooltip }) | null>({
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

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
/** A Lucide icon (its paths), as the page's other icons are drawn. */
export function icon(...paths: string[]): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg",
    svg = document.createElementNS(NS, "svg");
  for (const [k, v] of Object.entries({
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    class: "lucide",
    "aria-hidden": "true",
  }))
    svg.setAttribute(k, v);
  for (const d of paths) svg.appendChild(document.createElementNS(NS, "path")).setAttribute("d", d);
  return svg;
}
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
function step(view: EditorView, by: number, round = false) {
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

const same = (a: lsp.SignatureHelp, b: lsp.SignatureHelp) =>
  a.signatures.length === b.signatures.length && a.signatures.every((s, i) => s.label === b.signatures[i].label);
/** What's shown now, as the server is told it with the next question (the form the person went to included). */
const told = (s: Shown | null | undefined) => (s ? { ...s.data, activeSignature: s.active } : undefined);
const paramOf = (d: lsp.SignatureHelp, i: number) => d.signatures[i]?.activeParameter ?? d.activeParameter;

const asker = ViewPlugin.fromClass(
  class {
    /** The question that's out: an answer to an older one is dropped. */
    req: { pos: number; drop: boolean } | null = null;
    timer = 0;
    constructor(readonly view: EditorView) {}
    update(u: ViewUpdate) {
      if (this.req) {
        if (u.selectionSet && !u.docChanged) {
          this.req.drop = true;
          this.req = null;
        } else if (u.docChanged) this.req.pos = u.changes.mapPos(this.req.pos);
      }
      const shown = u.state.field(shownField, false);
      // The editor lost the keyboard: the box goes (a moment later, as an update can't change the state itself).
      if (u.focusChanged && !u.view.hasFocus && shown) {
        setTimeout(() => {
          if (!this.view.hasFocus && this.view.state.field(shownField, false))
            this.view.dispatch({ effects: setShown.of(null) });
        }, 150);
        return;
      }
      const plugin = LSPPlugin.get(u.view);
      if (!plugin) return;
      let typed = "";
      if (u.docChanged && u.transactions.some((tr) => tr.isUserEvent("input.type"))) {
        const conf = plugin.client.serverCapabilities?.signatureHelpProvider;
        const triggers = [...(conf?.triggerCharacters || []), ...((shown && conf?.retriggerCharacters) || [])];
        u.changes.iterChanges((_fa, _ta, _fb, _tb, ins) => {
          const t = ins.toString();
          for (const ch of triggers) if (t.includes(ch)) typed = ch;
        });
      }
      if (typed)
        this.ask(plugin, {
          triggerKind: 2,
          isRetrigger: !!shown,
          triggerCharacter: typed,
          activeSignatureHelp: told(shown),
        });
      else if (shown && (u.selectionSet || u.docChanged)) {
        clearTimeout(this.timer);
        this.timer = window.setTimeout(
          () => this.ask(plugin, { triggerKind: 3, isRetrigger: true, activeSignatureHelp: told(shown) }),
          200,
        );
      }
    }
    ask(plugin: LSPPlugin, context: lsp.SignatureHelpContext) {
      clearTimeout(this.timer);
      const view = this.view,
        pos = view.state.selection.main.head;
      const say = (text: string) => {
        if (context.triggerKind === 1) view.state.facet(hostOf)?.say(text);
      };
      if (!plugin.client.connected) return;
      if (plugin.client.serverCapabilities && !plugin.client.serverCapabilities.signatureHelpProvider)
        return say(i18n.t("codeTools:hover.noSignatureHelp"));
      if (this.req) this.req.drop = true;
      const req = (this.req = { pos, drop: false });
      try {
        plugin.client.sync();
      } catch {
        return;
      }
      plugin.client
        .request<lsp.SignatureHelpParams, lsp.SignatureHelp | null>("textDocument/signatureHelp", {
          context,
          position: plugin.toPosition(pos),
          textDocument: { uri: plugin.uri },
        })
        .then(
          (r) => {
            if (req.drop) return;
            if (this.req === req) this.req = null;
            const cur = view.state.field(shownField, false);
            if (r && r.signatures.length) {
              const alike = !!cur && same(cur.data, r);
              // (While the cursor only moves along, the form the person chose stays.)
              const active =
                alike && context.triggerKind === 3
                  ? cur!.active
                  : Math.min(r.activeSignature ?? 0, r.signatures.length - 1);
              if (alike && cur!.active === active && paramOf(cur!.data, active) === paramOf(r, active)) return;
              view.dispatch({ effects: setShown.of({ data: r, active, pos: alike ? cur!.pos : req.pos }) });
            } else {
              if (cur) view.dispatch({ effects: setShown.of(null) });
              say(i18n.t("codeTools:hover.notInCall"));
            }
          },
          (e) => {
            if (!req.drop) say(i18n.t("codeTools:hover.signatureError", { error: e?.message || String(e) }));
          },
        );
    }
    destroy() {
      clearTimeout(this.timer);
      if (this.req) this.req.drop = true;
    }
  },
);

/** Shows the parameters of the call the cursor is in (the command "editor.signature"). */
export const showSignatureHelp: Command = (view) => {
  const plugin = LSPPlugin.get(view),
    ask = view.plugin(asker),
    cur = view.state.field(shownField, false);
  if (!plugin || !ask) return false;
  ask.ask(plugin, { triggerKind: 1, isRetrigger: !!cur, activeSignatureHelp: told(cur) });
  return true;
};

/** While the box shows (and the completion list doesn't): Escape closes it; Up and Down go round a function's forms
 *  (with only one form they move the cursor as ever). */
const quiet = (view: EditorView) => !!view.state.field(shownField, false) && completionStatus(view.state) == null;
const keys = Prec.highest(
  keymap.of([
    {
      key: "Escape",
      run: (view) => {
        if (!quiet(view)) return false;
        view.dispatch({ effects: setShown.of(null) });
        return true;
      },
    },
    { key: "ArrowUp", run: (view) => quiet(view) && step(view, -1, true) },
    { key: "ArrowDown", run: (view) => quiet(view) && step(view, 1, true) },
  ]),
);

/** Goes into a file's editor while its language server is connected (with the hover, hover.ts). */
export const lspSignature: Extension = [shownField, asker, keys];
