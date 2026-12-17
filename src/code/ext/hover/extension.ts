// What lsp.ts puts into a file's editor while its language server is connected: the hover box (by the pointer and
// by the keyboard) and the parameters' box.
import { Prec, type Extension } from "@codemirror/state";
import { hoverTooltip, keymap } from "@codemirror/view";
import { linter } from "@codemirror/lint";
import type { LSPClientExtension } from "@codemirror/lsp-client";
import { boxAt } from "./box";
import { pinned, setPinned } from "./keyboard";
import { lspSignature } from "./signature";

/** How long the pointer rests on a name before its box shows. */
const REST_MS = 300;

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
