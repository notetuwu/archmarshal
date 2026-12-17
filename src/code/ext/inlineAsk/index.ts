// A quick question about the code, asked in the text itself: with something selected (or the cursor on a line, or in
// a function), "Ask about this" (Ctrl+I, or the text's right-click menu) opens a small box under the last line of it,
// with those lines marked quietly while it's open. A question is typed there; the answer streams in above the field
// as the chat draws it (Markdown, code with Copy), and an answer with one block of code offers to put it in place of
// the code it's about, or under it, as one step to undo. It can be asked again: the box is a short conversation
// about the same code. Nothing of it is saved: Escape or × closes it and the conversation is gone, unless "Continue
// in a chat" made it a chat first (of the project, in a tile, when the folder is one; else an ordinary chat).
//
// The box is a block widget of the editor, drawn by React (as the peek is, ../peek/). It lives in the file's
// state, so it follows edits above it and stays with the file while its tab is open: shown again when the file is.
// One box per file at a time; asking about other code closes the one there was. A file kept from the model is never
// sent. The server's side is server/code/ask/; the asking itself is in ../inlineAsk-store.ts, its look in
// ../../css/inlineask.css.
//
// Here: model.ts (the conversation) with context.ts and actions.ts, field.ts and widget.tsx (in the editor's state),
// open.ts (the command), view.ts (what every editor has for it), about.ts, helpers.ts, and the box: AskBox.tsx with
// useAskBox.ts, AskHead.tsx, AskLog.tsx, AnswerText.tsx and AskForm.tsx.
import "./open";
export { inlineAsk } from "./view";
