// The peek, as VS Code has it: the places a name leads to (its references, its implementations, its definitions when
// there are several) shown in a box that opens in the text, under the line the cursor is on, instead of a list to
// pick from. At the left the code around the chosen place, coloured and with its line numbers, the place marked; at
// the right the places by file (a file folds), the chosen one marked. A click or Up and Down choose another, Enter or
// a double click goes there (its file opens in a tab), Escape closes the box and gives the keyboard back to the text,
// and a double click in the code goes to that line (a single click, the wheel and the scroll bars only look, as in
// VS Code). The box's height is dragged at its bottom edge, and kept.
//
// The language servers (../../lsp/) find the places and read the files: an open file's text as it is in its tab, any
// other from the disk. They call peekOpen() as soon as they start looking (the box says so), and fill it once they
// have the places. One peek at a time: a new one closes the last. It closes when its file's text changes, and when
// the editor shows another file (its state, kept while the file isn't shown, may still hold it: it's closed when the
// file is shown again, before it's drawn).
//
// The box is a block widget of the editor, drawn by React; the code in it is an editor of its own that can't be
// changed. Its look is in ../../css/peek.css.
//
// Here: view.ts (opening one, and what every editor has for it), model.ts (a peek), field.ts and widget.tsx (in the
// editor), PeekBox.tsx with PeekHead.tsx, PeekCode.tsx (code.ts) and PeekList.tsx, keys.ts, height.ts, current.ts.
export { peek, peekOpen } from "./view";
export type { PeekFill, PeekPlace, PeekPos } from "./types";
