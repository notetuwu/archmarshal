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
// The parts: parts.ts takes the server's answer apart, answer.ts draws it, box.ts makes the box with the problems,
// keyboard.ts shows it at the cursor, extension.ts puts it all in the editor. The parameters of a call are in
// signature.ts and signature-box.ts, the Markdown in markdown.ts, md-inline.ts and md-code.ts, the look in
// ../../css/hover.css.
export { lspHover } from "./extension";
export { showSignatureHelp } from "./signature";
