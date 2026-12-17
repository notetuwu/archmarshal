// The language server's commands of the editor (../../commands/ names them; cm/ runs them for the view's servers).
import type { EditorView } from "@codemirror/view";
import { formatView } from "../ext/format";
import type { LspCtx } from "./types";
import { navigation } from "./navigate";
import { renameAt } from "./rename";

export function lspCommands(ctx: LspCtx) {
  const { jump, references } = navigation(ctx);
  return {
    definition: (v: EditorView) => {
      void jump(v, "definition");
      return true;
    },
    typeDefinition: (v: EditorView) => {
      void jump(v, "typeDefinition");
      return true;
    },
    implementation: (v: EditorView) => {
      void jump(v, "implementation");
      return true;
    },
    peekDefinition: (v: EditorView) => {
      void jump(v, "definition", true);
      return true;
    },
    peekImplementation: (v: EditorView) => {
      void jump(v, "implementation", true);
      return true;
    },
    references: (v: EditorView) => {
      references(v);
      return true;
    },
    rename: (v: EditorView) => {
      void renameAt(ctx, v);
      return true;
    },
    // (Prettier first: ext/format.ts. When neither it nor the server can, what is up with the server is said, if this kind of file has one.)
    format: (v: EditorView) => {
      void formatView(v, {
        noServer: ctx.shows(v) ? () => ctx.noServer(v) : undefined,
      });
      return true;
    },
  };
}
