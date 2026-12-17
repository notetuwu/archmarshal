// What the language server says is at the cursor, asked when the menu opens: where the name leads and whether it
// can be renamed. The menu's entries (entries.ts, nav-entries.ts) are decided from it.
import type { EditorView } from "@codemirror/view";
import { LSPPlugin } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";
import i18n from "i18next";
import { ask, judge, locsOf, spotAt, type Spot } from "../here";

// ---- What the language server says is at the cursor ----
// The menu fits the place it's opened on, as VS Code's does: on a name it asks the file's server, all at once, where
// the name leads (definition, type definition, implementations, references) and whether it can be renamed. The menu
// waits for the answers a moment at most (WAIT_MS: a server on this computer answers in a few milliseconds), and
// what's known then decides which entries it has and in what order: an entry that leads nowhere (implementations of
// a plain function, a type definition that's built in) is left out, and on a name's own definition, its references
// come first and "Go to definition" is greyed (its tooltip says this is the definition). An answer that comes later
// only greys an entry, so nothing moves under the pointer. On a comment, a string, a word of the language or blank
// space there's nothing of the server's: the menu is the editing entries, search and the palette.
/** How long the menu waits for the server's first answers before it's shown. */
const WAIT_MS = 180;
/** The server's answers (undefined: not answered, or not yet); `renameOff`: why the name can't be renamed. */
interface Facts {
  def?: lsp.Location[];
  type?: lsp.Location[];
  impl?: lsp.Location[];
  refs?: lsp.Location[];
  renameOff?: string;
}
export class Probe {
  facts: Facts = {};
  readonly spot: Spot;
  uri = "";
  pos: lsp.Position = { line: 0, character: 0 };
  readonly ready: Promise<void>;
  private subs = new Set<() => void>();
  constructor(view: EditorView) {
    const head = view.state.selection.main.head,
      spot = (this.spot = spotAt(view.state, head));
    const p = LSPPlugin.get(view),
      client = p?.client.connected ? p.client : null,
      asks: Promise<void>[] = [];
    if (p && client && (spot.kind === "name" || spot.kind === "string")) {
      client.sync();
      this.uri = p.uri;
      this.pos = p.toPosition(head);
      const caps = client.serverCapabilities || {},
        at = { textDocument: { uri: p.uri }, position: this.pos };
      const get = (
        key: "def" | "type" | "impl" | "refs",
        cap: keyof lsp.ServerCapabilities,
        method: string,
        extra = {},
      ) => {
        if (caps[cap])
          asks.push(
            ask<Parameters<typeof locsOf>[0]>(client, method, { ...at, ...extra }, 5000).then((r) => {
              if (r !== undefined) {
                this.facts[key] = locsOf(r);
                this.changed();
              }
            }),
          );
      };
      // (A string leads somewhere only by its definition: a module's path to its file.)
      get("def", "definitionProvider", "textDocument/definition");
      if (spot.kind === "name") {
        get("type", "typeDefinitionProvider", "textDocument/typeDefinition");
        get("impl", "implementationProvider", "textDocument/implementation");
        get("refs", "referencesProvider", "textDocument/references", { context: { includeDeclaration: true } });
        const rp = caps.renameProvider;
        if (rp && typeof rp === "object" && rp.prepareProvider) {
          let why = "";
          asks.push(
            ask<lsp.PrepareRenameResult | null>(client, "textDocument/prepareRename", at, 5000, (m) => (why = m)).then(
              (r) => {
                if (why || r === null) {
                  this.facts.renameOff = why
                    ? i18n.t("codeTools:menu.renameError", { name: spot.text, error: why })
                    : i18n.t("codeTools:menu.renameOff", { name: spot.text });
                  this.changed();
                }
              },
            ),
          );
        }
      }
    }
    this.ready = Promise.race([Promise.all(asks).then(() => {}), new Promise<void>((r) => setTimeout(r, WAIT_MS))]);
  }
  sub(f: () => void) {
    this.subs.add(f);
    return () => {
      this.subs.delete(f);
    };
  }
  private changed() {
    for (const f of this.subs) f();
  }
  atDefinition() {
    return this.facts.def ? judge.atDefinition(this.facts.def, this.uri, this.pos) : this.spot.defining;
  }
  otherTypes() {
    return this.facts.type && judge.otherTypes(this.facts.type, this.facts.def, this.uri, this.pos);
  }
  otherImpls() {
    return this.facts.impl && judge.otherImplementations(this.facts.impl, this.facts.def, this.uri, this.pos);
  }
}
/** Which of the server's entries the menu has, and whether the references lead: decided once, when it's shown. */
export interface Plan {
  shown: Set<string>;
  atDef: boolean;
}
export function planOf(probe: Probe): Plan {
  const { spot, facts: f } = probe;
  if (spot.kind === "string")
    return {
      atDef: false,
      shown: new Set(
        f.def?.length && !judge.atDefinition(f.def, probe.uri, probe.pos)
          ? ["editor.definition", "editor.peekDefinition"]
          : [],
      ),
    };
  if (spot.kind !== "name") return { atDef: false, shown: new Set() };
  const shown = new Set(["editor.definition", "editor.peekDefinition", "editor.references", "editor.rename"]);
  if (probe.otherTypes()?.length !== 0) shown.add("editor.typeDefinition");
  if (probe.otherImpls()?.length !== 0) {
    shown.add("editor.implementation");
    shown.add("editor.peekImplementation");
  }
  return { atDef: probe.atDefinition(), shown };
}
