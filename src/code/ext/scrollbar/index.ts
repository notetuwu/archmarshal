// The editor's own scrollbars, drawn the same in every browser and wide enough to grab, as VS Code's are: a bar down
// the right (14 px) and one along the bottom (11 px) while the text is wider than the pane. Scrolling itself stays
// the browser's (the wheel, the touchpad and the keys scroll as smoothly as ever); only the bars are ours: the
// browser's own are hidden (scrollbar.css) and these follow where the text is scrolled to. The thumb can be dragged,
// a click on the track jumps there (and can be dragged on from there), and the wheel over a bar scrolls the text.
// The thumbs show while the pointer is over the editor or it's being scrolled, and fade a moment after.
//
// Inside the bar down the right is VS Code's overview: a canvas with a mark for every line changed since the last
// commit (at the left; the diff view's changes when it's on), a match of the find field while it's open and the
// selection's other occurrences (in the middle), every error and warning (at the right), and a line across where each
// cursor is. Marks are placed by where their line is drawn, so folded code, the diff view's removed lines and wrapped
// lines are counted as they are seen. Their colours are read from the stylesheet (so they follow the theme and a code
// theme's background) and redrawn only when something they show changes.
// The parts: Bars.ts (one editor's bars), marks.ts (what the overview marks), draw.ts (measuring and drawing),
// pointer.ts (dragging, clicking, the wheel); the look is ../../css/scrollbar.css.
import type { Extension } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import { Bars } from "./Bars";
import { H, V } from "./draw";

/** The editor's class that hides the browser's own bars (only where ours are). */
const own = EditorView.editorAttributes.of({ class: "cs-sb-own" });
/** Going to a place keeps it out from under the bars. */
const margins = EditorView.scrollMargins.of(() => ({ right: V, bottom: H }));
export const scrollbar: Extension = [ViewPlugin.fromClass(Bars), own, margins];
