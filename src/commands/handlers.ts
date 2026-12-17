// What the commands do, given by the parts of the page that are there (useCommands), and running one; also the
// recently used ones the palette shows first.
import { useEffect, useRef } from "react";
import type { EditorView } from "@codemirror/view";
import { BY_ID } from "./list";
import { bump } from "./store";
import type { CommandDef } from "./types";

type Handler = () => void | boolean;
interface Scope {
  el: () => HTMLElement | null;
  handlers: { current: Partial<Record<string, Handler>> };
}
const scopes = new Set<Scope>();
/** The editor's commands: each runs on a file's view (code/cm.ts gives them once it's loaded). */
const editorCommands = new Map<string, (view: EditorView) => boolean>();
export function setEditorCommands(map: Record<string, (view: EditorView) => boolean>) {
  for (const [k, f] of Object.entries(map)) editorCommands.set(k, f);
  bump();
}
/** The editor the keyboard is in, or was in last (what the palette's editor commands work on). */
let lastEditor: EditorView | null = null;
let findView: ((el: HTMLElement) => EditorView | null) | null = null;
export function setFindView(f: (el: HTMLElement) => EditorView | null) {
  findView = f;
}
export const editorAt = (el: Element | null) => {
  const dom = el?.closest?.(".cm-editor") as HTMLElement | null;
  return dom && findView ? findView(dom) : null;
};
addEventListener(
  "focusin",
  (e) => {
    const v = editorAt(e.target as Element);
    if (v) lastEditor = v;
  },
  true,
);
const visible = (el: HTMLElement | null) =>
  !!el && el.isConnected && (el.checkVisibility ? el.checkVisibility() : el.offsetParent !== null);
const liveEditor = () => (lastEditor && visible(lastEditor.dom) ? lastEditor : null);

/** Gives what this part of the page does for some commands, while it's there. `el`: the part (its commands are found
 *  when it's shown; the one the keyboard is in first); none for the frame's own, which come last. */
export function useCommands(el: { current: HTMLElement | null } | null, handlers: Partial<Record<string, Handler>>) {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    const s: Scope = { el: () => (el ? el.current : document.body), handlers: ref };
    scopes.add(s);
    bump();
    return () => {
      scopes.delete(s);
      bump();
    };
  }, [el]);
}
/** The handlers for a command, the best first: the part the keyboard (or the editor last used) is in, the other parts
 *  that are shown, then the frame. */
function handlersFor(id: string): Handler[] {
  const at = (document.activeElement as HTMLElement | null) || null,
    ed = liveEditor()?.dom || null;
  const ranked: [number, Handler][] = [];
  for (const s of scopes) {
    const h = s.handlers.current[id],
      el = s.el();
    if (!h || !visible(el)) continue;
    const frame = el === document.body;
    ranked.push([frame ? 3 : el!.contains(at) ? 0 : ed && el!.contains(ed) ? 1 : 2, h]);
  }
  return ranked.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}
/** Whether a command can be run now (the palette lists those). */
export function available(c: CommandDef): boolean {
  if (c.when === "editor") return editorCommands.has(c.id) && !!liveEditor();
  return handlersFor(c.id).length > 0;
}
/** Runs a command. `view`: the editor the key was pressed in. Says whether something took it. */
export function run(id: string, view?: EditorView | null): boolean {
  const c = BY_ID.get(id);
  if (!c) return false;
  remember(id);
  if (c.when === "editor") {
    const f = editorCommands.get(id),
      v = view || liveEditor();
    if (!f || !v) return false;
    if (!view) v.focus();
    return f(v) !== false;
  }
  for (const h of handlersFor(id)) if (h() !== false) return true;
  return false;
}

// ---- Recently used (the palette shows them first) ----
const RECENT = "portal-commands-recent";
export const recent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT) || "[]");
  } catch {
    return [];
  }
};
function remember(id: string) {
  if (id === "palette") return;
  try {
    localStorage.setItem(RECENT, JSON.stringify([id, ...recent().filter((x) => x !== id)].slice(0, 8)));
  } catch {
    /* storage blocked */
  }
}
