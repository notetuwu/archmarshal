// Commands and their keyboard shortcuts, as in an editor: every action that has a key is a command here, with a name
// the command palette (Ctrl+Shift+P, CommandPalette.tsx) finds it by, and keys the person can change (Settings →
// Keyboard shortcuts, KeysTab.tsx; saved on the server, server/code/editor.ts). One listener on the window, ahead of
// everything else on the page, turns keys into commands, so a key means the same everywhere and nothing else on the
// page has its own hidden one.
//
// What a command does is given by the part of the page it belongs to while it's there (`useCommands`): the frame
// (App.tsx) for its own commands, each code view (CodeSpace.tsx) for its files, and the editor (code/cm.ts, loaded
// when first needed) for what's done to the text. A command whose part isn't on the page can't be run, and the
// palette doesn't offer it.
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import type { EditorView } from "@codemirror/view";
import type { KeyBindings } from "../shared/editor";
import { api, put } from "./api";

/** Where a command's keys work. "global": anywhere on the page; "code": while a code view is shown; "editor": while
 *  the keyboard is in a file's text (the palette runs it on the file last typed in). */
export type When = "global" | "code" | "editor";
export interface CommandDef {
  id: string; title: string; category: string; when: When;
  /** Its keys unless the person changed them: "Ctrl+Shift+P"; two steps one after the other: "Ctrl+K Ctrl+S". */
  keys?: string[];
  /** Its keys also work in a terminal (a terminal takes all other keys for itself). */
  terminal?: boolean;
  /** Other words the palette finds it by (what other editors call it). */
  also?: string;
}

export const COMMANDS: CommandDef[] = [
  // ---- The window ----
  { id: "palette", title: "Show all commands", category: "View", also: "command palette", when: "global", keys: ["Ctrl+Shift+P", "F1"], terminal: true },
  { id: "window.reload", title: "Reload the window", category: "View", also: "refresh developer", when: "global" },
  { id: "view.sidebar", title: "Show or hide the side bar", category: "View", also: "toggle sidebar explorer files primary", when: "global", keys: ["Ctrl+B"] },
  { id: "view.leftBar", title: "Fold or unfold the left bar", category: "View", also: "toggle sidebar navigation narrow", when: "global", keys: ["Ctrl+Alt+B"] },
  { id: "view.terminal", title: "Show or hide the terminal", category: "View", also: "toggle terminal panel console shell", when: "global", keys: ["Ctrl+`"], terminal: true },
  { id: "chat.new", title: "New chat", category: "Chat", when: "global", keys: ["Ctrl+Alt+N"] },
  // (The chat in front gives it: voice/Talk.tsx.)
  { id: "chat.talk", title: "Talk with this chat (conversation mode), or stop", category: "Chat", also: "voice conversation speak jarvis spoken replies background tasks toggle", when: "global" },
  // (ProjectView.tsx gives it while a project's page is shown.)
  { id: "project.goToChat", title: "Go to a chat of this project…", category: "Chat", also: "switch open chats tabs sessions quick open editors", when: "global", keys: ["Alt+C"] },
  // (Only while a project with a test command is shown: projects/ProjectView.tsx.)
  { id: "project.tests", title: "Run the project's tests", category: "Project", also: "test npm jest vitest pytest check", when: "global" },
  { id: "settings.open", title: "Open settings", category: "Preferences", when: "global", keys: ["Ctrl+,"] },
  { id: "settings.usage", title: "Open usage and limits", category: "Preferences", also: "plan limit quota credit left cost", when: "global" },
  { id: "settings.keys", title: "Open keyboard shortcuts", category: "Preferences", also: "keybindings hotkeys keys", when: "global", keys: ["Ctrl+K Ctrl+S"] },
  { id: "settings.editor", title: "Open the code editor's settings", category: "Preferences", also: "theme colours snippets ai suggestions", when: "global" },
  { id: "settings.lsp", title: "Open language servers", category: "Preferences", also: "lsp install typescript python", when: "global" },
  // ---- The tabs of a code view's side bar ----
  { id: "side.files", title: "Show the files", category: "View", also: "explorer tree", when: "code", keys: ["Ctrl+Shift+E"] },
  { id: "side.search", title: "Search in all files", category: "View", also: "find in files grep replace", when: "code", keys: ["Ctrl+Shift+F"] },
  { id: "side.git", title: "Show source control", category: "View", also: "git changes scm commit", when: "code", keys: ["Ctrl+Shift+G"] },
  { id: "side.problems", title: "Show problems", category: "View", also: "errors warnings diagnostics problems panel list all files workspace", when: "code", keys: ["Ctrl+Shift+M"] },
  { id: "side.todos", title: "Show the to-dos", category: "View", also: "todo tree fixme checkboxes problems", when: "code" },
  { id: "side.stats", title: "Count files and lines of code", category: "View", also: "statistics cloc loc", when: "code" },
  { id: "side.types", title: "Make a type from an object", category: "View", also: "json to typescript interface convert", when: "code" },
  // ---- The files of a code view ----
  { id: "code.goToFile", title: "Go to a file…", category: "Files", also: "quick open find search", when: "code", keys: ["Ctrl+P", "Ctrl+E"] },
  // (Where the cursor was, across files, as VS Code's Go Back and Go Forward: code/navHistory.ts. The mouse's back and forward buttons run them too.)
  { id: "code.back", title: "Go back to where the cursor was", category: "Go", also: "navigate back previous location history", when: "code", keys: ["Alt+Left"] },
  { id: "code.forward", title: "Go forward again", category: "Go", also: "navigate forward next location history", when: "code", keys: ["Alt+Right"] },
  { id: "code.breadcrumbs", title: "Show or hide the breadcrumbs", category: "View", also: "toggle breadcrumbs path symbols navigation bar", when: "code" },
  { id: "code.save", title: "Save", category: "Files", when: "code", keys: ["Ctrl+S"] },
  { id: "code.autoSave", title: "Switch saving by itself on or off", category: "Files", also: "toggle auto save autosave", when: "code" },
  { id: "code.saveAll", title: "Save all", category: "Files", when: "code", keys: ["Ctrl+K S"] },
  { id: "code.close", title: "Close the file", category: "Files", when: "code", keys: ["Ctrl+F4"] },
  { id: "code.closeAll", title: "Close all files", category: "Files", when: "code", keys: ["Ctrl+K Ctrl+W"] },
  { id: "code.nextTab", title: "Next tab", category: "Files", when: "code", keys: ["Ctrl+PageDown"] },
  { id: "code.prevTab", title: "Previous tab", category: "Files", when: "code", keys: ["Ctrl+PageUp"] },
  { id: "code.split", title: "Split the editor to the right", category: "Files", when: "code", keys: ["Ctrl+\\"] },
  { id: "code.changes", title: "Show or hide what changed since the last commit", category: "Files", also: "toggle diff changes git", when: "code" },
  { id: "code.blame", title: "Toggle blame", category: "Files", also: "git blame annotate who changed this line author commit gitlens current line", when: "code" },
  { id: "code.follow", title: "Follow what the harness does, or stop", category: "Files", when: "code" },
  { id: "code.revert", title: "Revert the file to what's on disk", category: "Files", also: "reload discard", when: "code" },
  { id: "lsp.restart", title: "Restart the language server", category: "Language", also: "lsp typescript reload", when: "code" },
  { id: "chat.addRef", title: "Add the file or the selection to the chat", category: "Chat", also: "reference mention context at file lines insert selection claude", when: "code", keys: ["Alt+K"] },
  // ---- The text (CodeMirror's commands, and the language server's) ----
  { id: "editor.definition", title: "Go to definition", category: "Language", when: "editor", keys: ["F12"] },
  { id: "editor.typeDefinition", title: "Go to type definition", category: "Language", when: "editor" },
  { id: "editor.implementation", title: "Go to implementations", category: "Language", when: "editor", keys: ["Ctrl+F12"] },
  { id: "editor.references", title: "Find all references", category: "Language", also: "usages", when: "editor", keys: ["Shift+F12", "Shift+Alt+F12"] },
  { id: "editor.peekDefinition", title: "Peek at the definition", category: "Language", also: "peek definition inline", when: "editor", keys: ["Alt+F12"] },
  { id: "editor.peekImplementation", title: "Peek at the implementations", category: "Language", also: "peek implementations inline", when: "editor", keys: ["Ctrl+Shift+F12"] },
  { id: "editor.peekReferences", title: "Peek at the references", category: "Language", also: "peek usages inline", when: "editor" },
  { id: "editor.rename", title: "Rename the symbol", category: "Language", when: "editor", keys: ["F2"] },
  { id: "editor.format", title: "Format the file", category: "Language", also: "format document prettier", when: "editor", keys: ["Shift+Alt+F"] },
  { id: "editor.formatSelection", title: "Format the selection", category: "Language", also: "format range selection prettier", when: "editor", keys: ["Ctrl+K Ctrl+F"] },
  { id: "editor.pickFormatter", title: "Pick the formatter for this kind of file", category: "Language", also: "default formatter prettier format document with configure", when: "editor" },
  { id: "editor.suggest", title: "Suggest completions", category: "Language", also: "trigger suggest autocomplete intellisense", when: "editor", keys: ["Ctrl+Space"] },
  { id: "editor.signature", title: "Show the parameters", category: "Language", also: "signature help", when: "editor", keys: ["Ctrl+Shift+Space"] },
  { id: "editor.insertSnippet", title: "Insert a snippet", category: "Language", also: "snippets template surround with", when: "editor" },
  { id: "editor.hover", title: "Show what's under the cursor", category: "Language", also: "show hover type docs documentation", when: "editor", keys: ["Ctrl+K Ctrl+I"] },
  { id: "editor.problems", title: "Show the problems in the file, under it", category: "Language", also: "errors warnings diagnostics lint panel", when: "editor" },
  { id: "editor.nextProblem", title: "Go to the next problem", category: "Language", when: "editor", keys: ["F8"] },
  { id: "editor.prevProblem", title: "Go to the previous problem", category: "Language", when: "editor", keys: ["Shift+F8"] },
  { id: "editor.aiSuggest", title: "Ask the model for a suggestion here", category: "Suggestions", also: "inline ai completion copilot ghost text trigger", when: "editor", keys: ["Alt+\\"] },
  { id: "editor.aiToggle", title: "Switch suggestions as you type on or off", category: "Suggestions", also: "toggle inline ai completion copilot ghost text enable disable", when: "editor" },
  { id: "editor.problemHere", title: "Show the problems on this line", category: "Language", also: "error message diagnostics full text lens", when: "editor", keys: ["Alt+F8"] },
  { id: "editor.errorLens", title: "Show or hide problems in their lines", category: "Language", also: "error lens toggle inline diagnostics messages", when: "editor" },
  { id: "editor.indentGuides", title: "Show or hide the indent guides", category: "View", also: "indentation lines toggle whitespace", when: "editor" },
  { id: "editor.codeTheme", title: "Pick the code colours…", category: "Preferences", also: "color theme syntax highlighting atom one dark light dracula monokai", when: "editor" },
  { id: "editor.find", title: "Find", category: "Edit", when: "editor", keys: ["Ctrl+F"] },
  { id: "editor.replace", title: "Replace", category: "Edit", when: "editor", keys: ["Ctrl+H"] },
  { id: "editor.goToLine", title: "Go to a line…", category: "Go", when: "editor", keys: ["Ctrl+G"] },
  { id: "editor.matchingBracket", title: "Go to the matching bracket", category: "Go", when: "editor", keys: ["Ctrl+Shift+\\"] },
  { id: "editor.comment", title: "Comment or uncomment the line", category: "Edit", also: "toggle line comment", when: "editor", keys: ["Ctrl+/"] },
  { id: "editor.blockComment", title: "Comment or uncomment as a block", category: "Edit", also: "toggle block comment", when: "editor", keys: ["Shift+Alt+A"] },
  { id: "editor.cursorAbove", title: "Add a cursor above", category: "Selection", when: "editor", keys: ["Ctrl+Alt+Up"] },
  { id: "editor.cursorBelow", title: "Add a cursor below", category: "Selection", when: "editor", keys: ["Ctrl+Alt+Down"] },
  { id: "editor.nextMatch", title: "Add the next match to the selection", category: "Selection", also: "next occurrence multi cursor", when: "editor", keys: ["Ctrl+D"] },
  { id: "editor.allMatches", title: "Select all matches", category: "Selection", also: "all occurrences multi cursor", when: "editor", keys: ["Ctrl+Shift+L"] },
  { id: "editor.selectLine", title: "Select the line", category: "Selection", when: "editor", keys: ["Ctrl+L"] },
  { id: "editor.expand", title: "Expand the selection", category: "Selection", when: "editor", keys: ["Shift+Alt+Right"] },
  { id: "editor.moveUp", title: "Move the line up", category: "Edit", when: "editor", keys: ["Alt+Up"] },
  { id: "editor.moveDown", title: "Move the line down", category: "Edit", when: "editor", keys: ["Alt+Down"] },
  { id: "editor.copyUp", title: "Copy the line up", category: "Edit", when: "editor", keys: ["Shift+Alt+Up"] },
  { id: "editor.copyDown", title: "Copy the line down", category: "Edit", when: "editor", keys: ["Shift+Alt+Down"] },
  { id: "editor.deleteLine", title: "Delete the line", category: "Edit", when: "editor", keys: ["Ctrl+Shift+K"] },
  { id: "editor.lineAfter", title: "Insert a line below", category: "Edit", when: "editor", keys: ["Ctrl+Enter"] },
  { id: "editor.lineBefore", title: "Insert a line above", category: "Edit", when: "editor", keys: ["Ctrl+Shift+Enter"] },
  { id: "editor.indent", title: "Indent the line", category: "Edit", when: "editor", keys: ["Ctrl+]"] },
  { id: "editor.outdent", title: "Outdent the line", category: "Edit", when: "editor", keys: ["Ctrl+["] },
  { id: "editor.fold", title: "Fold", category: "Folding", when: "editor", keys: ["Ctrl+Shift+["] },
  { id: "editor.unfold", title: "Unfold", category: "Folding", when: "editor", keys: ["Ctrl+Shift+]"] },
  { id: "editor.foldAll", title: "Fold everything", category: "Folding", when: "editor", keys: ["Ctrl+K Ctrl+0"] },
  { id: "editor.unfoldAll", title: "Unfold everything", category: "Folding", when: "editor", keys: ["Ctrl+K Ctrl+J"] },
  // ---- The text's right-click menu (code/ext/contextMenu.tsx). Cut, copy and paste have no keys of their own: Ctrl+X, C and V are the browser's ----
  { id: "editor.contextMenu", title: "Show the text's menu", category: "Edit", also: "context menu right click", when: "editor", keys: ["Shift+F10"] },
  { id: "editor.cut", title: "Cut", category: "Edit", also: "clipboard", when: "editor" },
  { id: "editor.copy", title: "Copy", category: "Edit", also: "clipboard", when: "editor" },
  { id: "editor.paste", title: "Paste", category: "Edit", also: "clipboard insert", when: "editor" },
  { id: "editor.searchSelection", title: "Search for this in all files", category: "Edit", also: "find selection word in files grep", when: "editor" },
  { id: "editor.typeFromSelection", title: "Make a type from the selection", category: "Language", also: "json to typescript interface convert", when: "editor" },
  // (code/ext/inlineAsk.tsx: a small box under the code to ask a model about it.)
  { id: "editor.ask", title: "Ask about this", category: "Chat", also: "inline chat question explain ai model selection quick", when: "editor", keys: ["Ctrl+I"] },
];
const BY_ID = new Map(COMMANDS.map((c) => [c.id, c]));

// ---- Keys: what a key press is called ----
const NAMES: Record<string, string> = {
  Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", IntlBackslash: "IntlBackslash", Semicolon: ";", Quote: "'",
  Comma: ",", Period: ".", Slash: "/", Space: "Space", Enter: "Enter", NumpadEnter: "Enter", Escape: "Escape", Tab: "Tab", Backspace: "Backspace", Delete: "Delete",
  Insert: "Insert", Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
};
const MODS = ["Ctrl", "Shift", "Alt", "Meta"];
/** A key press as a shortcut is written ("Ctrl+Shift+P"): by where the key is, so it's the same whatever the
 *  keyboard's layout; null for a modifier on its own. */
export function comboOf(e: KeyboardEvent): string | null {
  const c = e.code;
  const key = NAMES[c] ?? (/^Key[A-Z]$/.test(c) ? c.slice(3) : /^Digit\d$/.test(c) ? c.slice(5) : /^F\d{1,2}$/.test(c) ? c : /^Numpad\d$/.test(c) ? `Num${c.slice(6)}` : null);
  if (!key) return null;
  return [e.ctrlKey && "Ctrl", e.shiftKey && "Shift", e.altKey && "Alt", e.metaKey && "Meta", key].filter(Boolean).join("+");
}
/** One spelling for a shortcut typed by hand (modifiers in one order, "cmd" as Meta). */
export function normalize(keys: string): string {
  return keys.trim().split(/\s+/).map((step) => {
    const parts = step.split(/\+(?!$)/).map((p) => p.trim()).filter(Boolean);
    const key = parts.pop() || "";
    const mods = new Set(parts.map((m) => ({ control: "Ctrl", ctrl: "Ctrl", shift: "Shift", alt: "Alt", option: "Alt", meta: "Meta", cmd: "Meta", win: "Meta" } as Record<string, string>)[m.toLowerCase()] || m));
    return [...MODS.filter((m) => mods.has(m)), key.length === 1 ? key.toUpperCase() : key].join("+");
  }).join(" ");
}
/** The key's character on this keyboard (Chromium tells it), so a German keyboard shows "Ctrl+#" where an American
 *  one shows "Ctrl+\". */
let layout: Map<string, string> | null = null;
(navigator as unknown as { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard?.getLayoutMap?.().then((m) => { layout = m; bump(); }).catch(() => {});
const CODE_OF = Object.fromEntries(Object.entries(NAMES).filter(([, n]) => n.length === 1).map(([code, n]) => [n, code]));
/** How a shortcut is shown: "Ctrl+Shift+P", with this keyboard's characters. */
export function label(keys: string): string {
  return keys.split(" ").map((step) => step.split(/\+(?!$)/).map((p) => {
    const code = CODE_OF[p] || (/^[A-Z0-9]$/.test(p) ? (/\d/.test(p) ? `Digit${p}` : `Key${p}`) : "");
    const ch = code && layout?.get(code);
    return ch && ch.length === 1 ? ch.toUpperCase() : p;
  }).join("+")).join(" ");
}

// ---- The person's changes, kept on the server (and in the browser, so they're there before it answers) ----
const LOCAL = "portal-keys";
let custom: KeyBindings = (() => { try { return JSON.parse(localStorage.getItem(LOCAL) || "{}"); } catch { return {}; } })();
let version = 0;
const listeners = new Set<() => void>();
function bump() { version++; table = null; for (const l of listeners) l(); }
export function useKeysVersion() { return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => version); }
api<{ bindings: KeyBindings }>("/api/code/keys").then((r) => { custom = r.bindings; localStorage.setItem(LOCAL, JSON.stringify(custom)); bump(); }).catch(() => {});
/** A command's keys now. */
export const keysOf = (id: string): string[] => custom[id] ?? BY_ID.get(id)?.keys ?? [];
export const isChanged = (id: string) => id in custom;
/** Gives a command other keys (null: back to its own). */
export function setKeys(id: string, keys: string[] | null) {
  const next = { ...custom };
  const own = BY_ID.get(id)?.keys ?? [];
  if (keys == null || (keys.length === own.length && keys.every((k, i) => k === own[i]))) delete next[id]; else next[id] = keys.map(normalize);
  custom = next;
  localStorage.setItem(LOCAL, JSON.stringify(custom));
  bump();
  put("/api/code/keys", { bindings: custom }).catch(() => {});
}
export function resetAllKeys() { custom = {}; localStorage.setItem(LOCAL, "{}"); bump(); put("/api/code/keys", { bindings: {} }).catch(() => {}); }
/** By shortcut, the commands it runs. */
let table: Map<string, CommandDef[]> | null = null;
function bindings() {
  if (table) return table;
  table = new Map();
  for (const c of COMMANDS) for (const k of keysOf(c.id)) { const list = table.get(k) || []; list.push(c); table.set(k, list); }
  return table;
}
/** The other commands a shortcut runs already (to say so before it's taken). */
export const usedBy = (keys: string, except: string) => (bindings().get(normalize(keys)) || []).filter((c) => c.id !== except);

// ---- What the commands do, given by the parts of the page that are there ----
type Handler = () => void | boolean;
interface Scope { el: () => HTMLElement | null; handlers: { current: Partial<Record<string, Handler>> } }
const scopes = new Set<Scope>();
/** The editor's commands: each runs on a file's view (code/cm.ts gives them once it's loaded). */
const editorCommands = new Map<string, (view: EditorView) => boolean>();
export function setEditorCommands(map: Record<string, (view: EditorView) => boolean>) { for (const [k, f] of Object.entries(map)) editorCommands.set(k, f); bump(); }
/** The editor the keyboard is in, or was in last (what the palette's editor commands work on). */
let lastEditor: EditorView | null = null;
let findView: ((el: HTMLElement) => EditorView | null) | null = null;
export function setFindView(f: (el: HTMLElement) => EditorView | null) { findView = f; }
const editorAt = (el: Element | null) => { const dom = el?.closest?.(".cm-editor") as HTMLElement | null; return dom && findView ? findView(dom) : null; };
addEventListener("focusin", (e) => { const v = editorAt(e.target as Element); if (v) lastEditor = v; }, true);
const visible = (el: HTMLElement | null) => !!el && el.isConnected && (el.checkVisibility ? el.checkVisibility() : el.offsetParent !== null);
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
    return () => { scopes.delete(s); bump(); };
  }, [el]);
}
/** The handlers for a command, the best first: the part the keyboard (or the editor last used) is in, the other parts
 *  that are shown, then the frame. */
function handlersFor(id: string): Handler[] {
  const at = (document.activeElement as HTMLElement | null) || null, ed = liveEditor()?.dom || null;
  const ranked: [number, Handler][] = [];
  for (const s of scopes) {
    const h = s.handlers.current[id], el = s.el();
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
    const f = editorCommands.get(id), v = view || liveEditor();
    if (!f || !v) return false;
    if (!view) v.focus();
    return f(v) !== false;
  }
  for (const h of handlersFor(id)) if (h() !== false) return true;
  return false;
}

// ---- Recently used (the palette shows them first) ----
const RECENT = "portal-commands-recent";
export const recent = (): string[] => { try { return JSON.parse(localStorage.getItem(RECENT) || "[]"); } catch { return []; } };
function remember(id: string) { if (id === "palette") return; try { localStorage.setItem(RECENT, JSON.stringify([id, ...recent().filter((x) => x !== id)].slice(0, 8))); } catch { /* storage blocked */ } }

// ---- The listener ----
/** The first key of a two-key shortcut was pressed: the second is waited for (and said in the status line). */
let pending: { keys: string; timer: number } | null = null;
let pendingNote: ((keys: string | null) => void) | null = null;
export function onPending(f: (keys: string | null) => void) { pendingNote = f; }
/** While a shortcut is being recorded (Settings), keys aren't commands. */
let recording = false;
export function setRecording(on: boolean) { recording = on; }
const FREE = /^(F\d{1,2}|Escape)$/;
function clearPending() { if (pending) { clearTimeout(pending.timer); pending = null; pendingNote?.(null); } }
addEventListener("keydown", (e) => {
  if (recording || e.isComposing) return;
  // (AltGr is Ctrl+Alt to the browser: it types characters, which are never shortcuts.)
  if (e.getModifierState?.("AltGraph")) return;
  const combo = comboOf(e);
  if (!combo) return;
  const keys = pending ? `${pending.keys} ${combo}` : combo;
  // (The editor's commands are for its text; in its find field, say, the keys are the field's.)
  // (A box in the text with keys of its own, as the question box of code/ext/inlineAsk.tsx, isn't the text.)
  const target = e.target as HTMLElement, near = editorAt(target), view = near && near.contentDOM.contains(target) && !target.closest?.("[data-own-keys]") ? near : null;
  const inTerm = !!target.closest?.(".xterm"), inField = !view && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable);
  // (A key without Ctrl, Alt or Meta types something in a field or the text: it's a shortcut only outside them.)
  const plain = !e.ctrlKey && !e.altKey && !e.metaKey && !FREE.test(combo.split("+").pop()!);
  const fits = (c: CommandDef) => {
    if (inTerm && !c.terminal) return false;
    if (c.when === "editor") return !!view;
    return !(plain && (inField || view));
  };
  const table = bindings(), list = (table.get(keys) || []).filter(fits);
  for (const c of list) {
    if (run(c.id, c.when === "editor" ? view : null)) { e.preventDefault(); e.stopPropagation(); clearPending(); return; }
  }
  if (!pending && !inTerm && [...table.keys()].some((k) => k.startsWith(`${keys} `))) {
    e.preventDefault(); e.stopPropagation();
    pending = { keys, timer: window.setTimeout(clearPending, 3000) };
    pendingNote?.(keys);
    return;
  }
  if (pending) { e.preventDefault(); e.stopPropagation(); clearPending(); }
}, true);

// ---- A list to pick one from, in the palette's box (references, several definitions) ----
export interface PickItem {
  label: string; /** A quieter part at the right (where it is). */ description?: string; /** Words, not code: not in monospace. */ plain?: boolean;
  /** An icon before the label; a word after it ("recently opened"); what the item stands for (a file's path). */
  icon?: ReactNode; note?: string; value?: string;
}
/** `find`: the list for what's typed, made by the asker (Go to a file's fuzzy match), instead of the palette's own. */
type PickReq = { placeholder: string; items: PickItem[]; resolve: (it: PickItem | null) => void; find?: (query: string) => PickItem[] };
let pickShow: ((r: PickReq) => void) | null = null, pickAgain: (() => void) | null = null;
export function onPick(f: (r: PickReq) => void, again?: () => void) { pickShow = f; pickAgain = again ?? null; }
/** Shows the items to pick one; null when the person went away without picking. */
export function pick(placeholder: string, items: PickItem[], find?: (query: string) => PickItem[]): Promise<PickItem | null> {
  return new Promise((resolve) => (pickShow ? pickShow({ placeholder, items, resolve, find }) : resolve(null)));
}
/** What `find` gives has changed (more files were found): the open list is made again. */
export function repick() { pickAgain?.(); }
