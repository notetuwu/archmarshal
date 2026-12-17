// The parameters of the call being typed (signature help), in a box above it: the function as code in the editor's
// colours with the parameter the cursor is in marked, what its doc comment says of that parameter, then what it says
// of the function. It opens when "(" or "," is typed (the server says which characters) or by its command, follows
// the cursor from parameter to parameter, and goes when the cursor leaves the call, on Escape, or when the editor
// loses the keyboard. A function with several forms says which one is shown ("1 of 2"): the arrows beside it, or the
// Up and Down keys (round from the last to the first), go through them. (The LSP client has one of its own, which shows the function's doc only.)
import i18n from "i18next";
import { Prec, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, keymap, type Command, type ViewUpdate } from "@codemirror/view";
import { completionStatus } from "@codemirror/autocomplete";
import { LSPPlugin } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";
import { hostOf } from "../shared";
import { setShown, shownField, step, type Shown } from "./signature-box";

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

/** Goes into a file's editor while its language server is connected (with the hover, extension.ts). */
export const lspSignature: Extension = [shownField, asker, keys];
