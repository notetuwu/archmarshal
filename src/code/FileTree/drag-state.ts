// What's being dragged out of a tree, for every tree on the page, and the word that something left a folder for
// another one. The one place this state lives.
/** The kind of data a dragged row carries (its own, so the editor's tabs and the chat's box don't take it). */
export const DRAG = "application/x-archmarshal-tree";
/** What's being dragged, for every tree on the page (a drag's data can't be read before it's dropped). */
let dragged: { root: string; path: string; dir: boolean } | null = null;
/** Said to every tree on the page when something left a folder for another one (a move between two folders of a
 *  project): the tree of the folder it left takes it out, and its open tab goes. */
export const LEFT = "cs:tree-left";
export const left = (root: string, path: string, dir: boolean, back = false) =>
  window.dispatchEvent(new CustomEvent(LEFT, { detail: { root, path, dir, back } }));
/** What's being dragged now (a file dropped on a chat's message box becomes a reference: ../code/chatRef.tsx). */
export const treeDragged = () => dragged;
export const setDragged = (d: typeof dragged) => {
  dragged = d;
};
