// The right-click menu of the code, as an editor has one: where a name leads (definition, type, implementations,
// references: only those that lead somewhere from this place, see "What the language server says" below), what
// changes the text (rename, format, change all occurrences), cut, copy and paste, then what's
// Archmarshal's own (search for this in all files, make a type from the selection) and the command palette. Every
// entry is a command (../../commands.ts), run through run() and shown with the keys the person set for it; one that
// can't work now (no language server, nothing selected, a file that can't be changed) is greyed, and its tooltip
// says why. A right click puts the cursor where it was made, unless that's inside the selection. Shift+F10 (the
// command "editor.contextMenu") opens the menu at the cursor.
//
// The menu is the kit's .menu, as the file tree's is (.menu.cs-ctx), drawn on the page's body so nothing cuts it off;
// what's its own is in ../css/contextmenu.css. The keyboard goes into it while it's open: arrows, Home and End move,
// Enter picks, Escape closes it and gives the keyboard back to the text.
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EditorSelection, type EditorState, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, closeHoverTooltips } from "@codemirror/view";
import { LSPPlugin } from "@codemirror/lsp-client";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import type * as lsp from "vscode-languageserver-protocol";
import {
  AlignLeft,
  ClipboardPaste,
  Command,
  Component,
  Copy,
  CornerDownRight,
  FileType,
  MessageCircleQuestion,
  MessageSquarePlus,
  Pencil,
  ScanSearch,
  Scissors,
  Search,
  Shapes,
  TextSelect,
  Waypoints,
} from "lucide-react";
import { keysOf, label, run, setEditorCommands } from "../../commands";
import { fileOf, hostOf } from "./shared";
import { formatOff } from "./format";
import { ask, judge, locsOf, spotAt, type Spot } from "./here";

// ---- What the menu's own commands do ----
const say = (view: EditorView, text: string) => view.state.facet(hostOf)?.say(text);
const locked = () => i18n.t("codeTools:menu.readOnly");
/** What cut and copy take: what's selected, or (nothing selected) the lines the cursors are on, whole. */
function taken(state: EditorState) {
  const parts: string[] = [],
    ranges: { from: number; to: number }[] = [];
  for (const r of state.selection.ranges)
    if (!r.empty) {
      parts.push(state.sliceDoc(r.from, r.to));
      ranges.push({ from: r.from, to: r.to });
    }
  if (parts.length) return { text: parts.join(state.lineBreak), ranges };
  let upto = -1;
  for (const r of state.selection.ranges) {
    const line = state.doc.lineAt(r.from);
    if (line.number > upto) {
      parts.push(line.text);
      ranges.push({ from: line.from, to: Math.min(state.doc.length, line.to + 1) });
    }
    upto = line.number;
  }
  return { text: parts.join(state.lineBreak) + state.lineBreak, ranges };
}
const clipboardSays = (e: unknown) =>
  (e as Error)?.name === "NotAllowedError"
    ? i18n.t("codeTools:menu.clipboardBlocked")
    : (e as Error)?.message || String(e);
function copy(view: EditorView) {
  const { text } = taken(view.state);
  navigator.clipboard
    .writeText(text)
    .catch((e) => say(view, i18n.t("codeTools:menu.copyError", { error: clipboardSays(e) })));
  return true;
}
function cut(view: EditorView) {
  const state = view.state;
  if (state.readOnly) {
    say(view, locked());
    return true;
  }
  const { text, ranges } = taken(state);
  navigator.clipboard.writeText(text).then(
    // (Taken out once it's safely copied, and only if nothing changed meanwhile.)
    () => {
      if (view.state === state) view.dispatch({ changes: ranges, scrollIntoView: true, userEvent: "delete.cut" });
    },
    (e) => say(view, i18n.t("codeTools:menu.cutError", { error: clipboardSays(e) })),
  );
  return true;
}
function paste(view: EditorView) {
  if (view.state.readOnly) {
    say(view, locked());
    return true;
  }
  navigator.clipboard.readText().then(
    (text) => {
      if (text && !view.state.readOnly)
        view.dispatch(view.state.replaceSelection(text.replace(/\r\n?/g, "\n")), {
          scrollIntoView: true,
          userEvent: "input.paste",
        });
    },
    (e) => say(view, i18n.t("codeTools:menu.pasteError", { error: clipboardSays(e) })),
  );
  return true;
}
/** What "this" is: what's selected, else the name the cursor is on ("" for neither). */
function subject(state: EditorState) {
  const sel = state.selection.main,
    word = sel.empty ? state.wordAt(sel.head) : null;
  return sel.empty ? (word ? state.sliceDoc(word.from, word.to) : "") : state.sliceDoc(sel.from, sel.to);
}
/** Shows a tab of the side bar and hands it something to start from. A tab is made the first time it's shown, so
 *  what it's given is sent once it's there to hear it. */
function toSide(tab: string, event: string, detail: Record<string, string>) {
  if (!run(`side.${tab}`)) return;
  const send = () => dispatchEvent(new CustomEvent(event, { detail }));
  const there = () => !!document.querySelector(`.cs-pane[data-tab="${tab}"]`);
  if (there()) return send();
  let tries = 0;
  const wait = () => {
    if (there()) setTimeout(send, 30);
    else if (++tries < 60) requestAnimationFrame(wait);
  };
  requestAnimationFrame(wait);
}
function searchThis(view: EditorView) {
  const query = subject(view.state).split("\n")[0].trim();
  if (!query) {
    say(view, i18n.t("codeTools:menu.searchNothing"));
    return true;
  }
  toSide("search", "cs:search", { query });
  return true;
}
function typeOfSelection(view: EditorView) {
  const sel = view.state.selection.main,
    text = view.state.sliceDoc(sel.from, sel.to);
  if (!text.trim()) {
    say(view, i18n.t("codeTools:menu.typeNothing"));
    return true;
  }
  toSide("types", "cs:types", { text });
  return true;
}
setEditorCommands({
  "editor.cut": cut,
  "editor.copy": copy,
  "editor.paste": paste,
  "editor.searchSelection": searchThis,
  "editor.typeFromSelection": typeOfSelection,
  "editor.contextMenu": (view) => {
    openAtCursor(view);
    return true;
  },
});

// ---- The entries, and whether each can work now ----
interface Entry {
  id: string;
  icon: typeof Copy;
  title: string;
  /** The keys shown when the command has none of its own (the browser's, for cut, copy and paste). */
  keys?: string;
  /** Why it can't work now ("": it can). */
  off: string;
  /** What it does, for the entries whose name doesn't say it all. */
  tip?: string;
  /** Done to the text before the command runs. */
  before?: (view: EditorView) => void;
}
// ---- What the language server says is at the cursor ----
// The menu fits the place it's opened on, as VS Code's does: on a name it asks the file's server, all at once, where
// the name leads (definition, type definition, implementations, references) and whether it can be renamed. The menu
// waits for the answers a moment at most (WAIT_MS: a server on this computer answers in a few milliseconds), and
// what's known then decides which entries it has and in what order: an entry that leads nowhere (implementations of
// a plain function, a type definition that's built in) is left out, and on a name's own definition, its references
// come first and "Go to definition" is greyed (its tooltip says this is the definition). An answer that comes later
// only greys an entry, so nothing moves under the pointer. On a comment, a string, a word of the language or blank
// space there's nothing of the server's: the menu is the editing entries, search and the palette.
/** How long the menu waits for the server's first answers before it's shown. */
const WAIT_MS = 180;
/** The server's answers (undefined: not answered, or not yet); `renameOff`: why the name can't be renamed. */
interface Facts {
  def?: lsp.Location[];
  type?: lsp.Location[];
  impl?: lsp.Location[];
  refs?: lsp.Location[];
  renameOff?: string;
}
class Probe {
  facts: Facts = {};
  readonly spot: Spot;
  uri = "";
  pos: lsp.Position = { line: 0, character: 0 };
  readonly ready: Promise<void>;
  private subs = new Set<() => void>();
  constructor(view: EditorView) {
    const head = view.state.selection.main.head,
      spot = (this.spot = spotAt(view.state, head));
    const p = LSPPlugin.get(view),
      client = p?.client.connected ? p.client : null,
      asks: Promise<void>[] = [];
    if (p && client && (spot.kind === "name" || spot.kind === "string")) {
      client.sync();
      this.uri = p.uri;
      this.pos = p.toPosition(head);
      const caps = client.serverCapabilities || {},
        at = { textDocument: { uri: p.uri }, position: this.pos };
      const get = (
        key: "def" | "type" | "impl" | "refs",
        cap: keyof lsp.ServerCapabilities,
        method: string,
        extra = {},
      ) => {
        if (caps[cap])
          asks.push(
            ask<Parameters<typeof locsOf>[0]>(client, method, { ...at, ...extra }, 5000).then((r) => {
              if (r !== undefined) {
                this.facts[key] = locsOf(r);
                this.changed();
              }
            }),
          );
      };
      // (A string leads somewhere only by its definition: a module's path to its file.)
      get("def", "definitionProvider", "textDocument/definition");
      if (spot.kind === "name") {
        get("type", "typeDefinitionProvider", "textDocument/typeDefinition");
        get("impl", "implementationProvider", "textDocument/implementation");
        get("refs", "referencesProvider", "textDocument/references", { context: { includeDeclaration: true } });
        const rp = caps.renameProvider;
        if (rp && typeof rp === "object" && rp.prepareProvider) {
          let why = "";
          asks.push(
            ask<lsp.PrepareRenameResult | null>(client, "textDocument/prepareRename", at, 5000, (m) => (why = m)).then(
              (r) => {
                if (why || r === null) {
                  this.facts.renameOff = why
                    ? i18n.t("codeTools:menu.renameError", { name: spot.text, error: why })
                    : i18n.t("codeTools:menu.renameOff", { name: spot.text });
                  this.changed();
                }
              },
            ),
          );
        }
      }
    }
    this.ready = Promise.race([Promise.all(asks).then(() => {}), new Promise<void>((r) => setTimeout(r, WAIT_MS))]);
  }
  sub(f: () => void) {
    this.subs.add(f);
    return () => {
      this.subs.delete(f);
    };
  }
  private changed() {
    for (const f of this.subs) f();
  }
  atDefinition() {
    return this.facts.def ? judge.atDefinition(this.facts.def, this.uri, this.pos) : this.spot.defining;
  }
  otherTypes() {
    return this.facts.type && judge.otherTypes(this.facts.type, this.facts.def, this.uri, this.pos);
  }
  otherImpls() {
    return this.facts.impl && judge.otherImplementations(this.facts.impl, this.facts.def, this.uri, this.pos);
  }
}
/** Which of the server's entries the menu has, and whether the references lead: decided once, when it's shown. */
interface Plan {
  shown: Set<string>;
  atDef: boolean;
}
function planOf(probe: Probe): Plan {
  const { spot, facts: f } = probe;
  if (spot.kind === "string")
    return {
      atDef: false,
      shown: new Set(
        f.def?.length && !judge.atDefinition(f.def, probe.uri, probe.pos)
          ? ["editor.definition", "editor.peekDefinition"]
          : [],
      ),
    };
  if (spot.kind !== "name") return { atDef: false, shown: new Set() };
  const shown = new Set(["editor.definition", "editor.peekDefinition", "editor.references", "editor.rename"]);
  if (probe.otherTypes()?.length !== 0) shown.add("editor.typeDefinition");
  if (probe.otherImpls()?.length !== 0) {
    shown.add("editor.implementation");
    shown.add("editor.peekImplementation");
  }
  return { atDef: probe.atDefinition(), shown };
}

function entriesFor(view: EditorView, probe: Probe, plan: Plan): (Entry | null)[] {
  const state = view.state,
    sel = state.selection.main;
  const plugin = LSPPlugin.get(view),
    server = plugin && plugin.client.connected ? plugin.client : null,
    caps = server?.serverCapabilities;
  const word = state.wordAt(sel.head),
    has = !sel.empty,
    locked = state.readOnly ? i18n.t("codeTools:menu.readOnly") : "";
  /** A language server's entry: there has to be a server, it has to know how, and (for a name's) a name there. */
  const asks = (cap: keyof lsp.ServerCapabilities, cant: string, named = true) =>
    !server
      ? i18n.t("codeTools:menu.noServer")
      : caps && !caps[cap]
        ? cant
        : named && !word
          ? i18n.t("codeTools:menu.notOnName")
          : "";
  const this_ = subject(state).split("\n")[0].trim(),
    short = this_.length > 24 ? `${this_.slice(0, 23)}…` : this_;
  // Why each of the server's entries leads nowhere here, from its answers ("": it leads somewhere, or isn't known yet).
  const f = probe.facts,
    n = probe.spot.text,
    atDef = probe.facts.def ? probe.atDefinition() : false;
  const types = probe.otherTypes(),
    impls = probe.otherImpls();
  const defOff =
    asks("definitionProvider", i18n.t("codeTools:menu.cantDefinition")) ||
    (f.def && !f.def.length ? i18n.t("codeTools:menu.noDefinition", { name: n }) : "") ||
    (atDef ? i18n.t("codeTools:menu.atDefinition", { name: n }) : "");
  const typeOff =
    asks("typeDefinitionProvider", i18n.t("codeTools:menu.cantTypeDefinition")) ||
    (!types || types.length
      ? ""
      : !f.type!.length
        ? i18n.t("codeTools:menu.noTypeDefinition", { name: n })
        : i18n.t("codeTools:menu.typeHere", { name: n }));
  const implOff =
    asks("implementationProvider", i18n.t("codeTools:menu.cantImplementation")) ||
    (!impls || impls.length
      ? ""
      : !f.impl!.length
        ? i18n.t("codeTools:menu.noImplementations", { name: n })
        : i18n.t("codeTools:menu.noOtherImplementations", { name: n }));
  const refsOff =
    asks("referencesProvider", i18n.t("codeTools:menu.cantReferences")) ||
    (f.refs && !f.refs.length ? i18n.t("codeTools:menu.noReferences", { name: n }) : "");
  const go: Record<string, Entry> = {
    "editor.definition": {
      id: "editor.definition",
      icon: CornerDownRight,
      title: i18n.t("codeTools:menu.definition"),
      off: defOff,
    },
    "editor.typeDefinition": {
      id: "editor.typeDefinition",
      icon: Shapes,
      title: i18n.t("codeTools:menu.typeDefinition"),
      off: typeOff,
    },
    "editor.implementation": {
      id: "editor.implementation",
      icon: Component,
      title: i18n.t("codeTools:menu.implementations"),
      off: implOff,
    },
    "editor.references": {
      id: "editor.references",
      icon: Waypoints,
      title: i18n.t("codeTools:menu.references"),
      off: refsOff,
      tip: i18n.t("codeTools:menu.referencesTip"),
    },
    "editor.peekDefinition": {
      id: "editor.peekDefinition",
      icon: ScanSearch,
      title: i18n.t("codeTools:menu.peekDefinition"),
      off: defOff,
      tip: i18n.t("codeTools:menu.peekDefinitionTip"),
    },
    "editor.peekImplementation": {
      id: "editor.peekImplementation",
      icon: ScanSearch,
      title: i18n.t("codeTools:menu.peekImplementations"),
      off: implOff,
      tip: i18n.t("codeTools:menu.peekImplementationsTip"),
    },
  };
  const order = plan.atDef
    ? [
        "editor.references",
        "editor.implementation",
        "editor.peekImplementation",
        "editor.typeDefinition",
        "editor.definition",
        "editor.peekDefinition",
      ]
    : [
        "editor.definition",
        "editor.typeDefinition",
        "editor.implementation",
        "editor.references",
        "editor.peekDefinition",
        "editor.peekImplementation",
      ];
  const nav = order.filter((id) => plan.shown.has(id)).map((id) => go[id]);
  const rename: Entry[] = plan.shown.has("editor.rename")
    ? [
        {
          id: "editor.rename",
          icon: Pencil,
          title: i18n.t("codeTools:menu.rename"),
          off: locked || asks("renameProvider", i18n.t("codeTools:menu.cantRename")) || f.renameOff || "",
        },
      ]
    : [];
  return [
    ...nav,
    ...(nav.length ? [null] : []),
    ...rename,
    {
      id: "editor.format",
      icon: AlignLeft,
      title: i18n.t("codeTools:menu.format"),
      off: formatOff(state, view),
      tip: i18n.t("codeTools:menu.formatTip"),
    },
    ...(has
      ? [
          {
            id: "editor.formatSelection",
            icon: AlignLeft,
            title: i18n.t("codeTools:menu.formatSelection"),
            off: formatOff(state, view, true),
            tip: i18n.t("codeTools:menu.formatTip"),
          },
        ]
      : []),
    {
      id: "editor.allMatches",
      icon: TextSelect,
      title: i18n.t("codeTools:menu.allMatches"),
      off: locked || (has || word ? "" : i18n.t("codeTools:menu.selectFirst")),
      tip: i18n.t("codeTools:menu.allMatchesTip"),
      before: (v) => {
        const s = v.state.selection.main,
          w = s.empty ? v.state.wordAt(s.head) : null;
        if (w) v.dispatch({ selection: EditorSelection.single(w.from, w.to) });
      },
    },
    null,
    { id: "editor.cut", icon: Scissors, title: i18n.t("codeTools:menu.cut"), keys: "Ctrl+X", off: locked },
    { id: "editor.copy", icon: Copy, title: i18n.t("codeTools:menu.copy"), keys: "Ctrl+C", off: "" },
    { id: "editor.paste", icon: ClipboardPaste, title: i18n.t("codeTools:menu.paste"), keys: "Ctrl+V", off: locked },
    null,
    {
      id: "editor.searchSelection",
      icon: Search,
      title: short ? i18n.t("codeTools:menu.searchFor", { text: short }) : i18n.t("codeTools:menu.search"),
      off: this_ ? "" : i18n.t("codeTools:menu.selectFirst"),
    },
    {
      id: "editor.typeFromSelection",
      icon: FileType,
      title: i18n.t("codeTools:menu.makeType"),
      off: sel.empty || !state.sliceDoc(sel.from, sel.to).trim() ? i18n.t("codeTools:menu.makeTypeOff") : "",
      tip: i18n.t("codeTools:menu.makeTypeTip"),
    },
    {
      id: "chat.addRef",
      icon: MessageSquarePlus,
      title: i18n.t("codeTools:menu.addToChat"),
      off: state.facet(hostOf)?.hidden(state.facet(fileOf)) ? i18n.t("codeTools:menu.hiddenFile") : "",
      tip: has ? i18n.t("codeTools:menu.addLinesTip") : i18n.t("codeTools:menu.addFileTip"),
    },
    {
      id: "editor.ask",
      icon: MessageCircleQuestion,
      title: i18n.t("codeTools:menu.ask"),
      off: state.facet(hostOf)?.hidden(state.facet(fileOf)) ? i18n.t("codeTools:menu.hiddenFile") : "",
      tip: has ? i18n.t("codeTools:menu.askSelectionTip") : i18n.t("codeTools:menu.askLineTip"),
    },
    null,
    { id: "palette", icon: Command, title: i18n.t("codeTools:menu.palette"), off: "" },
  ];
}

// ---- The menu ----
function Menu({
  view,
  probe,
  x,
  y,
  below,
  close,
}: {
  view: EditorView;
  probe: Probe;
  x: number;
  y: number;
  /** The line's height when opened at the cursor: the menu goes above the line when there's no room under it. */ below: number;
  close: (focus: boolean) => void;
}) {
  const { t } = useTranslation("codeTools");
  const [plan] = useState(() => planOf(probe));
  // (Answers that come while it's open grey what they rule out.)
  const [, redraw] = useReducer((k: number) => k + 1, 0);
  useEffect(() => probe.sub(redraw), [probe]);
  const rows = entriesFor(view, probe, plan);
  const entries = rows.filter((r): r is Entry => !!r);
  // (Opened with the keyboard, the first entry that works is the one the arrows start from.)
  const [at, setAt] = useState(() => (below ? entries.findIndex((e) => !e.off) : -1));
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const el = useRef<HTMLDivElement>(null);
  // It stays inside the window: left of the pointer, or above it, when there's no room right or below.
  useLayoutEffect(() => {
    const m = el.current!,
      w = m.offsetWidth,
      h = m.offsetHeight,
      edge = 6;
    const left = x + w + edge > innerWidth ? Math.max(edge, (below ? innerWidth - edge : x) - w) : x;
    const top =
      y + h + edge > innerHeight ? (y - below - h >= edge ? y - below - h : Math.max(edge, innerHeight - edge - h)) : y;
    setPlace({ left, top });
  }, [x, y, below]);
  // (The keyboard goes into it once it's where it belongs: what can't be seen can't take it.)
  const placed = !!place;
  useLayoutEffect(() => {
    if (placed) el.current?.focus({ preventScroll: true });
  }, [placed]);
  // It closes on a click elsewhere, when the text scrolls, when the window is left or resized, or when the keyboard
  // goes elsewhere (a key that opens the palette: onBlur below).
  useEffect(() => {
    const inside = (t: EventTarget | null) => t instanceof Node && !!el.current?.contains(t);
    const away = (e: Event) => {
      if (!inside(e.target)) close(false);
    };
    // (Only a scroll that moves the text under the menu: a chat that's being written beside the code scrolls too.)
    const moved = (e: Event) => {
      if (e.target instanceof Node && e.target.contains(view.dom)) close(false);
    };
    const gone = () => close(false);
    document.addEventListener("mousedown", away, true);
    document.addEventListener("scroll", moved, true);
    document.addEventListener("wheel", away, true);
    window.addEventListener("blur", gone);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("mousedown", away, true);
      document.removeEventListener("scroll", moved, true);
      document.removeEventListener("wheel", away, true);
      window.removeEventListener("blur", gone);
      window.removeEventListener("resize", gone);
    };
  }, [close, view]);
  const pick = (e: Entry) => {
    if (e.off) return;
    close(true);
    e.before?.(view);
    run(e.id, view);
  };
  const step = (by: number, from = at) => {
    for (let i = 1; i <= entries.length; i++) {
      const n = (((from + by * i) % entries.length) + entries.length) % entries.length;
      if (!entries[n].off) return setAt(n);
    }
  };
  const keys = (ev: React.KeyboardEvent) => {
    const k = ev.key;
    if (k === "ArrowDown") step(1);
    else if (k === "ArrowUp") step(-1, Math.max(at, 0));
    else if (k === "Home" || k === "PageUp") step(1, -1);
    else if (k === "End" || k === "PageDown") step(-1, 0);
    else if (k === "Enter" || k === " ") {
      if (entries[at]) pick(entries[at]);
    } else if (k === "Escape" || k === "Tab") close(true);
    else return;
    ev.preventDefault();
    ev.stopPropagation();
  };
  useEffect(() => {
    el.current?.querySelector(".menu-item.at")?.scrollIntoView({ block: "nearest" });
  }, [at]);
  return (
    <div
      ref={el}
      className="menu cs-ctx cs-code-ctx"
      role="menu"
      aria-label={t("menu.aria")}
      tabIndex={-1}
      style={place ? place : { left: 0, top: 0, visibility: "hidden" }}
      onKeyDown={keys}
      onContextMenu={(ev) => ev.preventDefault()}
      onMouseLeave={() => setAt(-1)}
      onBlur={(ev) => {
        if (!ev.currentTarget.contains(ev.relatedTarget)) close(false);
      }}
      aria-activedescendant={at >= 0 ? `cs-code-ctx-${at}` : undefined}
    >
      {rows.map((e, i) => {
        if (!e) return <hr key={i} />;
        const n = entries.indexOf(e),
          k = keysOf(e.id)[0],
          Icon = e.icon;
        return (
          <button
            type="button"
            key={e.id}
            id={`cs-code-ctx-${n}`}
            role="menuitem"
            tabIndex={-1}
            className={`menu-item${n === at ? " at" : ""}`}
            aria-disabled={e.off ? true : undefined}
            title={e.off || e.tip}
            onMouseMove={() => {
              if (!e.off && at !== n) setAt(n);
            }}
            onMouseDown={(ev) => ev.preventDefault()}
            onClick={() => pick(e)}
          >
            <Icon />
            <span className="grow">{e.title}</span>
            {(k || e.keys) && <span className="cap">{k ? label(k) : e.keys}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** The one menu that's open (there's never a second). */
let open: { root: Root; host: HTMLElement; view: EditorView } | null = null;
function closeMenu(focus = false, gone = false) {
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
function openMenu(view: EditorView, x: number, y: number, below = 0) {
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
function openAtCursor(view: EditorView) {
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

export const contextMenu: Extension = [
  EditorView.domEventHandlers({
    contextmenu(e, view) {
      const target = e.target as HTMLElement;
      // (The find field and the like keep the browser's menu: it's their text that's meant.)
      if (target.closest?.(".cm-panels, .cm-tooltip, input, textarea")) return false;
      e.preventDefault();
      // (From the keyboard's menu key: at the cursor.)
      if (e.button !== 2) {
        openAtCursor(view);
        return true;
      }
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }, false);
      if (!view.state.selection.ranges.some((r) => !r.empty && r.from <= pos && pos <= r.to))
        view.dispatch({ selection: { anchor: pos }, userEvent: "select.pointer" });
      openMenu(view, e.clientX, e.clientY);
      return true;
    },
  }),
  // The menu goes with the text it was opened on (another file shown in the editor, or the editor gone).
  ViewPlugin.define((view) => ({
    destroy() {
      if (open?.view === view) closeMenu(false, true);
    },
  })),
];
