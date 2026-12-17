// Opening and closing the menu (there's never a second): it's drawn on the page's body by a React root of its own,
// once the language server has answered what's at the cursor (or a moment has passed).
import { createRoot, type Root } from "react-dom/client";
import { EditorView, closeHoverTooltips } from "@codemirror/view";
import { Probe } from "./probe";
import { Menu } from "./Menu";

/** The one menu that's open (there's never a second). */
let open: { root: Root; host: HTMLElement; view: EditorView } | null = null;
export function closeMenu(focus = false, gone = false) {
  const was = open;
  if (!was) return;
  open = null;
  was.root.unmount();
  was.host.remove();
  was.view.dom.classList.remove("cs-ctx-open");
  // (`gone`: the editor itself is going, or changing the file it shows; nothing more is to be done to it.)
  if (gone) return;
  was.view.dispatch({ effects: closeHoverTooltips });
  if (focus) was.view.focus();
}
/** Counts the menus asked for: one that's still waiting for the server's answers is called off by a newer one, and by
 *  a click or a key meanwhile. */
let asked = 0;
export function openMenu(view: EditorView, x: number, y: number, below = 0) {
  closeMenu();
  const probe = new Probe(view),
    n = ++asked;
  const callOff = () => {
    if (asked === n) asked++;
  };
  document.addEventListener("mousedown", callOff, true);
  document.addEventListener("keydown", callOff, true);
  void probe.ready.then(() => {
    document.removeEventListener("mousedown", callOff, true);
    document.removeEventListener("keydown", callOff, true);
    if (asked === n && view.dom.isConnected) show(view, probe, x, y, below);
  });
}
function show(view: EditorView, probe: Probe, x: number, y: number, below: number) {
  // What the pointer's rest brings up about a name would stand beside the menu, or under it: the box that's there
  // goes, the one that was about to come is called off, and one already asked for stays unseen (.cs-ctx-open in
  // the stylesheet) until the menu closes. The Ctrl underline goes the same way.
  view.dom.dispatchEvent(new MouseEvent("mouseleave"));
  view.dispatch({ effects: closeHoverTooltips });
  view.dom.classList.add("cs-ctx-open");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  open = { root, host, view };
  root.render(<Menu view={view} probe={probe} x={x} y={y} below={below} close={closeMenu} />);
}
/** Opens the menu under the cursor (the keyboard's way); the cursor is brought into view first. */
export function openAtCursor(view: EditorView) {
  const head = view.state.selection.main.head,
    box = view.scrollDOM.getBoundingClientRect();
  const show = () => {
    const c = view.coordsAtPos(head);
    if (c) openMenu(view, Math.round(c.left), Math.round(c.bottom) + 2, Math.round(c.bottom - c.top) + 4);
    else openMenu(view, Math.round(box.left + box.width / 2), Math.round(box.top + box.height / 3));
  };
  const c = view.coordsAtPos(head);
  if (c && c.top >= box.top && c.bottom <= box.bottom) return show();
  // (The scroll it takes would close the menu: it opens once the text has come to rest.)
  view.dispatch({ effects: EditorView.scrollIntoView(head, { y: "center" }) });
  setTimeout(show, 80);
}
/** Whether the menu that's open was opened on this editor. */
export const openOn = (view: EditorView) => open?.view === view;
