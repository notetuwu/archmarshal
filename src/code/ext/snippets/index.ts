// Snippets and the list they're picked from. A snippet is a piece of code with places to fill in: typing its prefix
// offers it in the completion list (../completion/), picking it puts it in, and Tab and Shift+Tab go from one place
// to the next (Escape leaves them). There are the built-in ones of each language (builtin.ts, its rows in builtin-rows.ts), the person's
// own and the folder's (store.ts), all read as VS Code writes them (parse.ts, grammar.ts, variables.ts). "Insert a snippet"
// in the command palette lists the ones for the file; with text selected, a snippet that has $TM_SELECTED_TEXT goes
// around it.
export { snippets } from "./insert";
export {
  BUILT_IN,
  KEYWORD_PREFIXES,
  LANGUAGES,
  SETS,
  describe,
  languageOf,
  setName,
  sizeOf,
  type SnippetDef,
  type SnippetSet,
} from "./builtin";
export { preview, toTemplate } from "./parse";
export * from "./store";
