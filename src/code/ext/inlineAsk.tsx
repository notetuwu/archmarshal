// A quick question about the code, asked in the text itself: with something selected (or the cursor on a line, or in
// a function), "Ask about this" (Ctrl+I, or the text's right-click menu) opens a small box under the last line of it,
// with those lines marked quietly while it's open. A question is typed there; the answer streams in above the field
// as the chat draws it (Markdown, code with Copy), and an answer with one block of code offers to put it in place of
// the code it's about, or under it, as one step to undo. It can be asked again: the box is a short conversation
// about the same code. Nothing of it is saved: Escape or × closes it and the conversation is gone, unless "Continue
// in a chat" made it a chat first (of the project, in a tile, when the folder is one; else an ordinary chat).
//
// The box is a block widget of the editor, drawn by React (as the peek is, ./peek.tsx). It lives in the file's
// state, so it follows edits above it and stays with the file while its tab is open: shown again when the file is.
// One box per file at a time; asking about other code closes the one there was. A file kept from the model is never
// sent. The server's side is server/code/ask.ts; the asking itself is in inlineAsk-store.ts, its look in
// ../css/inlineask.css.
import { Fragment, useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  Prec,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
  type Text,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  closeHoverTooltips,
  keymap,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { language, syntaxTree } from "@codemirror/language";
import { isolateHistory } from "@codemirror/commands";
import type { SyntaxNode } from "@lezer/common";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import i18n from "i18next";
import { Trans, useTranslation } from "react-i18next";
import {
  ArrowUp,
  BetweenHorizontalStart,
  Check,
  Copy,
  Lock,
  MessageCircleQuestion,
  Replace,
  Square,
  SquarePen,
  TriangleAlert,
  X,
} from "lucide-react";
import type { ModelList } from "../../../shared/types";
import { run, setEditorCommands } from "../../commands";
import { CodeLines, textOf, useCopy, type Node } from "../../CodeBlock";
import { ModelMenu } from "../../ModelMenu";
import { fileOf, hostOf } from "./shared";
import { suggestNow } from "./inlineAi-store";
import {
  askModelId,
  loadModels,
  modelsNow,
  pollAsk,
  setAskModelId,
  startAsk,
  stopAsk,
  toChat,
  type AskReq,
} from "./inlineAsk-store";
import { projectsNow } from "./inlineAsk-bridge";

/** How much of the file around it goes along: lines before and after, and characters at most. */
const BEFORE_LINES = 80,
  AFTER_LINES = 40,
  BEFORE_CHARS = 6000,
  AFTER_CHARS = 3000,
  CODE_CHARS = 16000;

type Kind = "selection" | "line" | "function";
type TurnState = "asking" | "thinking" | "writing" | "done" | "stopped" | "error";
interface Turn {
  q: string;
  a: string;
  state: TurnState;
  error: string;
  model: string;
  id: string;
  ctrl: AbortController | null;
}

// ---- The log's height, kept ----
const KEY = "portal-ask-height";
const MIN_H = 80;
function savedHeight(view: EditorView) {
  const n = Number(localStorage.getItem(KEY));
  return n >= MIN_H ? n : Math.round(view.defaultLineHeight * 16);
}
const friendly = (e: unknown) => {
  const m = (e as Error)?.message || String(e);
  return /failed to fetch|networkerror|load failed/i.test(m) ? i18n.t("codeTools:ask.noServer") : m;
};
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
/** What a model wrote before its answer, between think tags, isn't part of it. */
const answerOf = (a: string) =>
  a
    .replace(/<think>[\s\S]*?(<\/think>|$)/g, "")
    .replace(/^[\s\S]*?<\/think>/, "")
    .replace(/^\s+/, "");
/** The fenced blocks of an answer (as they'd be drawn): their language and text. */
function blocksOf(md: string): { lang: string; text: string }[] {
  const out: { lang: string; text: string }[] = [],
    re = /^ {0,3}(`{3,}|~{3,})([^\n`]*)\n([\s\S]*?)\n {0,3}\1[ \t]*$/gm;
  for (let m; (m = re.exec(md));) out.push({ lang: m[2].trim().split(/\s+/)[0] || "", text: m[3] });
  return out;
}

// ---- What it's about, in the editor's state ----
interface Ask {
  m: AskModel;
  from: number;
  to: number;
}
const setAsk = StateEffect.define<Ask | null>();
const setRange = StateEffect.define<{ from: number; to: number }>();
/** The last line of what it's about (a selection that ends at the start of a line ends on the line before). */
const lastLine = (a: { from: number; to: number }, doc: Text) =>
  doc.lineAt(a.to > a.from && doc.lineAt(a.to).from === a.to ? a.to - 1 : a.to);
const askField = StateField.define<Ask | null>({
  create: () => null,
  update(v, tr) {
    let set = false;
    for (const e of tr.effects)
      if (e.is(setAsk)) {
        v = e.value;
        set = true;
      }
    if (v && tr.docChanged && !set) {
      // (It follows the text: what's typed right before or after it isn't part of it.)
      const from = tr.changes.mapPos(v.from, 1),
        to = Math.max(from, tr.changes.mapPos(v.to, -1));
      v = { ...v, from, to };
    }
    if (v) for (const e of tr.effects) if (e.is(setRange)) v = { ...v, from: e.value.from, to: e.value.to };
    return v;
  },
  provide: (f) =>
    EditorView.decorations.compute([f], (s): DecorationSet => {
      const a = s.field(f);
      if (!a) return Decoration.none;
      const doc = s.doc,
        first = doc.lineAt(Math.min(a.from, doc.length)),
        last = lastLine(a, doc),
        marks: Range<Decoration>[] = [];
      for (let n = first.number; n <= last.number && n < first.number + 3000; n++)
        marks.push(ON.range(doc.line(n).from));
      marks.push(Decoration.widget({ widget: new AskWidget(a.m), block: true, side: 1 }).range(last.to));
      return Decoration.set(marks, true);
    }),
});
const ON = Decoration.line({ class: "cs-ask-on" });

/** What "this" is: what's selected; without a selection the function the cursor is in (when it's not a big one), else
 *  the cursor's line. */
const FN =
  /^(ArrowFunction|Lambda\w*|(Function|Method|Constructor|Func)(Declaration|Definition|Expression|Item|Decl|Def|Literal))$/;
const NAME =
  /^(VariableDefinition|PropertyDefinition|PropertyName|Identifier|Name|VariableName|BoundIdentifier|FieldIdentifier|TypeIdentifier)$/;
function nameIn(n: SyntaxNode, st: EditorState): string {
  for (let c = n.firstChild; c; c = c.nextSibling)
    if (NAME.test(c.type.name) && c.to - c.from <= 60) return st.sliceDoc(c.from, c.to);
  return "";
}
function aboutHere(st: EditorState): { kind: Kind; from: number; to: number; name: string } {
  const sel = st.selection.main,
    doc = st.doc;
  if (!sel.empty) {
    let to = sel.to;
    if (to > sel.from && doc.lineAt(to).from === to) to--;
    return { kind: "selection", from: sel.from, to, name: "" };
  }
  for (let n: SyntaxNode | null = syntaxTree(st).resolveInner(sel.head, 1); n; n = n.parent) {
    if (!FN.test(n.type.name)) continue;
    // (`const f = () => …` is the whole statement, with its name.)
    let node = n;
    if (
      /^(ArrowFunction|FunctionExpression)$/.test(n.type.name) &&
      n.parent &&
      /^VariableDeclaration$/.test(n.parent.type.name)
    )
      node = n.parent;
    const a = doc.lineAt(node.from),
      b = doc.lineAt(node.to);
    if (b.number === a.number) continue;
    if (b.number - a.number > 200) break;
    return { kind: "function", from: a.from, to: b.to, name: nameIn(node, st) || nameIn(n, st) };
  }
  const line = doc.lineAt(sel.head);
  return { kind: "line", from: line.from, to: line.to, name: "" };
}

// ---- The conversation ----
class AskModel {
  turns: Turn[] = [];
  draft = "";
  modelId = askModelId() || suggestNow().settings.model || "";
  /** A sentence for the whole box (Continue in a chat failed). */
  note = "";
  continuing = false;
  closed = false;
  /** The keyboard goes into the field when it's drawn; scrolled into sight once. */
  focus = true;
  shown = false;
  height: number;
  lastHeight = 0;
  private subs = new Set<() => void>();
  constructor(
    public view: EditorView,
    readonly kind: Kind,
    readonly name: string,
    /** Why nothing can be asked here ("": it can). */ readonly locked: string,
  ) {
    this.height = savedHeight(view);
  }
  sub(f: () => void) {
    this.subs.add(f);
    return () => {
      this.subs.delete(f);
    };
  }
  changed() {
    for (const f of this.subs) f();
  }
  /** Where it is now (null: the view shows another file, or it's closed). */
  where(): Ask | null {
    const v = this.view.state.field(askField, false);
    return v && v.m === this ? v : null;
  }
  get busy() {
    const t = this.turns.at(-1);
    return !!t && (t.state === "asking" || t.state === "thinking" || t.state === "writing");
  }
  /** Its lines, as the head says them. */
  lines(): { from: number; to: number } | null {
    const a = this.where();
    return a ? { from: this.view.state.doc.lineAt(a.from).number, to: lastLine(a, this.view.state.doc).number } : null;
  }

  /** What's sent along with every question: the code as it is now, and some of the file around it. */
  private context(): Omit<AskReq, "model" | "turns" | "question"> | string {
    const a = this.where();
    if (!a) return i18n.t("codeTools:ask.detached");
    const st = this.view.state,
      doc = st.doc,
      path = st.facet(fileOf),
      host = st.facet(hostOf),
      at = host?.locate(path);
    const first = doc.lineAt(a.from),
      last = lastLine(a, doc);
    let code = st.sliceDoc(a.from, a.to);
    if (code.length > CODE_CHARS)
      code = `${code.slice(0, CODE_CHARS)}\n… (cut: it goes on for ${plural(doc.lineAt(a.to).number - doc.lineAt(a.from + CODE_CHARS).number, "more line")})`;
    const b0 = doc.line(Math.max(1, first.number - BEFORE_LINES)),
      a1 = doc.line(Math.min(doc.lines, last.number + AFTER_LINES));
    let before = first.number > 1 ? doc.sliceString(b0.from, first.from).replace(/\n$/, "") : "",
      beforeFrom = b0.number;
    while (before.length > BEFORE_CHARS && before.includes("\n")) {
      before = before.slice(before.indexOf("\n") + 1);
      beforeFrom++;
    }
    let after = last.number < doc.lines ? doc.sliceString(doc.line(last.number + 1).from, a1.to) : "";
    while (after.length > AFTER_CHARS && after.includes("\n")) after = after.slice(0, after.lastIndexOf("\n"));
    const ext = /\.([\w+-]+)$/.exec(path)?.[1] || "";
    return {
      path,
      ...(at ? { root: at.root, rel: at.rel } : {}),
      language: st.facet(language)?.name || ext,
      lines: { from: first.number, to: last.number },
      kind: this.kind,
      ...(this.name ? { name: this.name } : {}),
      code,
      before: before.slice(-BEFORE_CHARS),
      beforeFrom,
      after: after.slice(0, AFTER_CHARS),
      afterFrom: last.number + 1,
    };
  }
  /** The questions that have an answer (an error has none). */
  private answered() {
    return this.turns.filter((t) => answerOf(t.a).trim() && t.state !== "error" && !t.ctrl);
  }

  async send(text: string) {
    const q = text.trim();
    if (!q || this.busy || this.locked || this.continuing) return;
    if (!this.modelId) {
      this.note = i18n.t("codeTools:ask.pickModel");
      return this.changed();
    }
    const ctx = this.context();
    const t: Turn = { q, a: "", state: "asking", error: "", model: this.modelId, id: "", ctrl: new AbortController() };
    const earlier = this.answered().map((x) => ({ q: x.q, a: answerOf(x.a) }));
    this.turns.push(t);
    this.draft = "";
    this.note = "";
    this.changed();
    if (typeof ctx === "string") {
      t.state = "error";
      t.error = ctx;
      t.ctrl = null;
      return this.changed();
    }
    const signal = t.ctrl!.signal;
    try {
      t.id = await startAsk({ ...ctx, model: this.modelId, turns: earlier, question: q });
      if (signal.aborted) {
        stopAsk(t.id);
        return;
      }
      for (let at = 0; ;) {
        const r = await pollAsk(t.id, at, signal);
        t.a += r.text;
        at = r.at;
        if (r.error) t.error = r.error;
        t.state = r.done
          ? r.error && !answerOf(t.a).trim()
            ? "error"
            : r.error
              ? "stopped"
              : "done"
          : answerOf(t.a)
            ? "writing"
            : r.thinking
              ? "thinking"
              : "asking";
        this.changed();
        if (r.done) break;
      }
    } catch (e) {
      if (signal.aborted) t.state = "stopped";
      else {
        t.state = "error";
        t.error = friendly(e);
      }
      this.changed();
    } finally {
      t.ctrl = null;
      this.changed();
    }
  }
  /** Stops the answer that's being written (what came of it stays). */
  stop() {
    const t = this.turns.at(-1);
    if (!t?.ctrl) return;
    t.ctrl.abort();
    if (t.id) stopAsk(t.id);
    t.state = "stopped";
    this.changed();
  }
  /** Closes the box (the answer under way stops); `focus`: the keyboard goes back to the text. */
  close(focus: boolean) {
    this.stop();
    this.closed = true;
    if (this.where()) this.view.dispatch({ effects: setAsk.of(null) });
    if (focus) this.view.focus();
  }

  /** Puts code from an answer in place of what it's about (`below`: on a new line under it), as one step to undo. */
  put(code: string, below: boolean) {
    const a = this.where(),
      view = this.view,
      st = view.state,
      host = st.facet(hostOf);
    if (!a) return;
    if (st.readOnly) {
      host?.say(i18n.t("codeTools:menu.readOnly"));
      return;
    }
    const text = code.replace(/\r\n?/g, "\n");
    if (below) {
      const end = lastLine(a, st.doc).to;
      view.dispatch({
        changes: { from: end, insert: `\n${text}` },
        annotations: isolateHistory.of("full"),
        userEvent: "input",
      });
      host?.say(i18n.t("codeTools:ask.insertedToast", { line: st.doc.lineAt(end).number }), true);
    } else {
      view.dispatch({
        changes: { from: a.from, to: a.to, insert: text },
        effects: setRange.of({ from: a.from, to: a.from + text.length }),
        annotations: isolateHistory.of("full"),
        userEvent: "input",
      });
      host?.say(i18n.t("codeTools:ask.replacedToast"), true);
    }
  }

  /** The conversation becomes a chat, with the code as its first message's context; the box closes. */
  async toChat() {
    if (this.continuing) return;
    this.stop();
    const turns = this.answered().map((t) => ({ q: t.q, a: answerOf(t.a), model: t.model }));
    if (!turns.length) {
      this.note = i18n.t("codeTools:ask.askFirst");
      return this.changed();
    }
    const ctx = this.context();
    if (typeof ctx === "string") {
      this.note = ctx;
      return this.changed();
    }
    this.continuing = true;
    this.note = "";
    this.changed();
    try {
      const { before: _b, after: _a, beforeFrom: _bf, afterFrom: _af, ...about } = ctx;
      const r = await toChat({ ...about, model: this.modelId, turns });
      const host = this.view.state.facet(hostOf),
        pj = projectsNow();
      this.close(false);
      if (!pj) {
        host?.say(i18n.t("codeTools:ask.chatCreatedToast"), true);
        return;
      }
      pj.refresh();
      // (A chat of a project is shown in its project, once the page's list of projects has it.)
      if (r.project)
        for (let i = 0; i < 40 && !projectsNow()?.byChat.has(r.chatId); i++)
          await new Promise((ok) => setTimeout(ok, 150));
      (projectsNow() || pj).openChat(r.chatId);
    } catch (e) {
      this.continuing = false;
      this.note = i18n.t("codeTools:ask.chatError", { error: friendly(e) });
      this.changed();
    }
  }
}

// ---- Opening it ----
function openAsk(view: EditorView): boolean {
  const st = view.state,
    host = st.facet(hostOf),
    path = st.facet(fileOf),
    was = st.field(askField, false);
  const r = aboutHere(st);
  if (was) {
    const sel = st.selection.main,
      first = st.doc.lineAt(was.from).from,
      end = lastLine(was, st.doc).to;
    // (Asked again about the same code, or with the cursor in it: the keyboard goes back into the box.)
    if ((sel.empty && sel.head >= first && sel.head <= end) || (r.from === was.from && r.to === was.to)) {
      was.m.focus = true;
      if (was.m.view !== view) was.m.view = view;
      view.dispatch({ effects: EditorView.scrollIntoView(end, { y: "nearest" }) });
      was.m.changed();
      return true;
    }
    was.m.stop();
    was.m.closed = true;
  }
  const name = path.split("/").pop() || path;
  const locked = host?.hidden(path) ? i18n.t("codeTools:ask.hiddenFile", { file: name }) : "";
  const m = new AskModel(view, r.kind, r.name, locked);
  // (The box about the name under the pointer would lie over it.)
  view.dispatch({ effects: [setAsk.of({ m, from: r.from, to: r.to }), closeHoverTooltips] });
  return true;
}
setEditorCommands({ "editor.ask": openAsk });

// ---- The widget ----
const roots = new WeakMap<HTMLElement, Root>();
class AskWidget extends WidgetType {
  constructor(readonly m: AskModel) {
    super();
  }
  eq(o: AskWidget) {
    return o.m === this.m;
  }
  get estimatedHeight() {
    return this.m.lastHeight || 140;
  }
  toDOM(view: EditorView) {
    const dom = document.createElement("div");
    dom.className = "cs-ask";
    // (Its keys are its own: the commands of the text don't run while the keyboard is in it. ../../commands.ts)
    dom.setAttribute("data-own-keys", "");
    this.m.view = view;
    const root = createRoot(dom);
    roots.set(dom, root);
    root.render(<AskBox m={this.m} dom={dom} />);
    return dom;
  }
  destroy(dom: HTMLElement) {
    const root = roots.get(dom);
    if (root) {
      roots.delete(dom);
      setTimeout(() => root.unmount());
    }
    // (Closed while the keyboard was in it: the keyboard goes back to the text.)
    const view = this.m.view;
    if (dom.contains(document.activeElement))
      queueMicrotask(() => {
        if (document.activeElement === document.body && view.dom.isConnected) view.focus();
      });
  }
  // (Everything in it is its own: the editor around it doesn't take its keys, clicks or selection.)
  ignoreEvent() {
    return true;
  }
}

/** Per editor: the box as wide as the text that's in sight (not the longest line), and Escape in the text closing it. */
const askView = ViewPlugin.fromClass(
  class {
    private measure = {
      key: "cs-ask-w",
      read: (view: EditorView) => {
        const gutters = view.dom.querySelector<HTMLElement>(".cm-gutters");
        const left = gutters ? gutters.offsetWidth : 0;
        return { left, width: Math.max(120, view.scrollDOM.clientWidth - left) };
      },
      write: ({ left, width }: { left: number; width: number }, view: EditorView) => {
        view.dom.style.setProperty("--cs-ask-l", `${left}px`);
        view.dom.style.setProperty("--cs-ask-w", `${width}px`);
      },
    };
    constructor(view: EditorView) {
      if (view.state.field(askField, false)) view.requestMeasure(this.measure);
    }
    update(u: ViewUpdate) {
      const was = u.startState.field(askField, false),
        now = u.state.field(askField, false);
      if (was && was.m !== now?.m && !was.m.closed) {
        was.m.stop();
        was.m.closed = true;
      }
      if (now && (u.geometryChanged || was !== now)) u.view.requestMeasure(this.measure);
    }
  },
);
const escape = keymap.of([
  {
    key: "Escape",
    run: (view) => {
      const a = view.state.field(askField, false);
      if (!a) return false;
      a.m.close(true);
      return true;
    },
  },
]);

// (Ahead of the editor's own Escape, which would only make a selection a cursor while the box stays.)
export const inlineAsk: Extension = [askField, askView, Prec.high(escape)];

// ---- The box ----
function AskBox({ m, dom }: { m: AskModel; dom: HTMLElement }) {
  const { t } = useTranslation("codeTools");
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => m.sub(redraw), [m]);
  const box = useRef<HTMLDivElement>(null),
    field = useRef<HTMLTextAreaElement>(null),
    log = useRef<HTMLDivElement>(null);
  const [models, setModels] = useState<ModelList | null>(modelsNow());
  const [unread, setUnread] = useState("");
  useEffect(() => {
    let here = true;
    loadModels().then(
      (l) => {
        if (here) {
          setModels(l);
          setUnread("");
        }
      },
      (e) => {
        if (here) setUnread(friendly(e));
      },
    );
    return () => {
      here = false;
    };
  }, []);

  // The keyboard comes here when it opens (and when asked again); the box is brought into sight once.
  useEffect(() => {
    if (m.focus) {
      m.focus = false;
      (field.current && !field.current.disabled ? field.current : box.current)?.focus({ preventScroll: true });
    }
    if (m.shown) return;
    m.shown = true;
    const view = m.view;
    view.requestMeasure({
      read: () => ({
        b: dom.getBoundingClientRect(),
        port: view.scrollDOM.getBoundingClientRect(),
        line: view.defaultLineHeight,
      }),
      write: ({ b, port, line }) => {
        const below = b.bottom - port.bottom + 8,
          room = b.top - port.top - line * 2;
        if (below > 0 && room > 0) view.scrollDOM.scrollTop += Math.min(below, room);
      },
    });
  });
  // The editor measures the box again whenever its height changes (an answer growing).
  useEffect(() => {
    const ro = new ResizeObserver(() => {
      m.lastHeight = dom.offsetHeight;
      if (m.view.dom.isConnected) m.view.requestMeasure();
    });
    ro.observe(dom);
    return () => ro.disconnect();
  }, [m, dom]);
  // The field grows with what's typed, from one line to 200px.
  useLayoutEffect(() => {
    const t = field.current;
    if (!t) return;
    t.style.height = "0px";
    t.style.height = `${Math.min(200, Math.max(26, t.scrollHeight))}px`;
  }, [m.draft]);
  // The log follows the answer as it grows, unless it was scrolled up to read.
  const stick = useRef(true);
  useLayoutEffect(() => {
    const el = log.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });

  // The log's height, dragged at the line under it.
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const grip = e.currentTarget,
      y0 = e.clientY,
      h0 = log.current?.offsetHeight || m.height,
      max = Math.max(MIN_H, m.view.scrollDOM.clientHeight - 140);
    grip.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      m.height = Math.round(Math.min(max, Math.max(MIN_H, h0 + ev.clientY - y0)));
      box.current?.style.setProperty("--cs-ask-h", `${m.height}px`);
    };
    const up = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", up);
      try {
        localStorage.setItem(KEY, String(m.height));
      } catch {
        /* storage blocked */
      }
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  };

  const lines = m.lines(),
    busy = m.busy,
    list = models?.models || [];
  const picked = list.find((x) => x.id === m.modelId),
    modelName = picked?.name || m.modelId.slice(m.modelId.indexOf("::") + 2);
  const one = !!lines && lines.from === lines.to,
    at = { line: lines?.from, from: lines?.from, to: lines?.to };
  const parts = { b: <b />, span: <span /> };
  const head = !lines ? (
    <Trans t={t} i18nKey="ask.head.none" components={parts} />
  ) : m.kind === "function" ? (
    m.name ? (
      <Trans t={t} i18nKey="ask.head.function" values={{ ...at, name: m.name }} components={parts} />
    ) : (
      <Trans t={t} i18nKey="ask.head.functionUnnamed" values={at} components={parts} />
    )
  ) : m.kind === "selection" ? (
    one ? (
      <Trans t={t} i18nKey="ask.head.selectionLine" values={at} components={parts} />
    ) : (
      <Trans t={t} i18nKey="ask.head.selectionLines" values={at} components={parts} />
    )
  ) : one ? (
    <Trans t={t} i18nKey="ask.head.line" values={at} components={parts} />
  ) : (
    <Trans t={t} i18nKey="ask.head.lines" values={at} components={parts} />
  );
  // What to do instead, when nothing can be asked as it stands.
  const hint = m.locked
    ? null
    : unread
      ? t("ask.modelsError", { error: unread })
      : models && !list.length
        ? t("ask.noModels")
        : !m.modelId
          ? t("ask.pickModel")
          : models && !picked && m.turns.at(-1)?.state !== "error"
            ? t("ask.modelDown", { model: modelName })
            : "";
  const readOnly = m.view.state.readOnly;
  const send = () => {
    void m.send(m.draft);
  };
  const keys = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!busy) send();
    }
  };
  const answered = m.turns.some((x) => answerOf(x.a).trim() && x.state !== "error" && !x.ctrl);
  return (
    <div
      ref={box}
      className="cs-ask-in"
      tabIndex={-1}
      style={{ ["--cs-ask-h" as string]: `${m.height}px` }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          m.close(true);
        }
      }}
      onMouseDown={(e) => {
        if (e.target === box.current) e.preventDefault();
      }}
      onContextMenu={(e) => e.stopPropagation() /* (the browser's own menu, to copy from an answer) */}
    >
      <div className="cs-ask-head">
        <MessageCircleQuestion />
        <span className="cs-ask-what" title={t("ask.headTip")}>
          {head}
        </span>
        <button
          type="button"
          className="btn small cs-ask-cont"
          disabled={!answered || m.continuing}
          title={answered ? t("ask.continueTip") : t("ask.askFirst")}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void m.toChat()}
        >
          <SquarePen />
          <span>{m.continuing ? t("ask.continuing") : t("ask.continue")}</span>
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t("common:actions.closeEscTip")}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => m.close(true)}
        >
          <X />
        </button>
      </div>
      {(m.turns.length > 0 || m.locked) && (
        <div
          className="cs-ask-log"
          ref={log}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 12;
          }}
        >
          {m.locked && (
            <div className="cs-ask-locked">
              <Lock />
              <span>{m.locked}</span>
            </div>
          )}
          {m.turns.map((turn, i) => {
            const text = answerOf(turn.a),
              blocks = turn.state === "done" ? blocksOf(text) : [];
            return (
              <Fragment key={i}>
                <div className="rc-msg me">{turn.q}</div>
                <div className="rc-msg ai">
                  {text && <AnswerText text={text} />}
                  {!text && (turn.state === "asking" || turn.state === "thinking") && (
                    <div className="muted dots">{turn.state === "thinking" ? t("ask.thinking") : t("ask.asking")}</div>
                  )}
                  {turn.state === "error" && (
                    <div className="msg-error">
                      <TriangleAlert />
                      <span>{turn.error || t("ask.noAnswer")}</span>
                    </div>
                  )}
                  {turn.state === "stopped" && (
                    <div className="cs-ask-quiet">
                      {turn.error
                        ? t("ask.stoppedError", { error: turn.error })
                        : text
                          ? t("ask.stopped")
                          : t("ask.stoppedEarly")}
                    </div>
                  )}
                  {blocks.length === 1 && !readOnly && (
                    <div className="cs-ask-acts">
                      <button
                        type="button"
                        className="btn small"
                        title={t("ask.undoTip")}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => m.put(blocks[0].text, false)}
                      >
                        <Replace />{" "}
                        {m.kind === "selection"
                          ? t("ask.replaceSelection")
                          : m.kind === "function"
                            ? t("ask.replaceFunction")
                            : t("ask.replaceLine")}
                      </button>
                      <button
                        type="button"
                        className="btn small"
                        title={t("ask.undoTip")}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => m.put(blocks[0].text, true)}
                      >
                        <BetweenHorizontalStart /> {t("ask.insertBelow")}
                      </button>
                    </div>
                  )}
                </div>
              </Fragment>
            );
          })}
        </div>
      )}
      {m.turns.length > 0 && <div className="cs-ask-grip" title={t("git.resizeTip")} onPointerDown={drag} />}
      {(hint || m.note) && (
        <div className={`cs-ask-note${m.note || (hint && models) ? " warn" : ""}`}>
          {(m.note || hint) && <TriangleAlert />}
          <span>{m.note || hint}</span>
        </div>
      )}
      <form
        className="cp-box"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) m.stop();
          else send();
        }}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) {
            e.preventDefault();
            field.current?.focus();
          }
        }}
      >
        <textarea
          ref={field}
          rows={1}
          value={m.draft}
          disabled={!!m.locked}
          aria-label={t("ask.questionAria")}
          placeholder={
            m.locked ? t("ask.lockedPlaceholder") : m.turns.length ? t("ask.followUpPlaceholder") : t("ask.placeholder")
          }
          onChange={(e) => {
            m.draft = e.target.value;
            redraw();
          }}
          onKeyDown={keys}
        />
        <div className="cp-tools">
          <ModelMenu
            models={models || { models: [], sources: [] }}
            value={m.modelId}
            onOpenSettings={() => run("settings.open")}
            onChange={(id) => {
              m.modelId = id;
              setAskModelId(id);
              m.note = "";
              redraw();
              field.current?.focus();
            }}
          />
          <span className="cp-tools-fill" />
          <button
            type={busy ? "button" : "submit"}
            className={`rc-send${busy ? " stop" : ""}`}
            disabled={!busy && (!m.draft.trim() || !m.modelId || !!m.locked || m.continuing)}
            title={busy ? t("common:actions.stop") : t("ask.sendTip")}
            onClick={busy ? () => m.stop() : undefined}
          >
            {busy ? <Square /> : <ArrowUp />}
          </button>
        </div>
      </form>
    </div>
  );
}

/** An answer: Markdown as the chat draws it; its code blocks with the language, Copy and the editor's colours. */
const MD = {
  a: ({ node: _node, ...props }: any) => <a {...props} target="_blank" rel="noreferrer" />,
  pre: Fence as any,
};
function AnswerText({ text }: { text: string }) {
  return (
    <div className="md">
      <Markdown remarkPlugins={[remarkGfm]} components={MD}>
        {text}
      </Markdown>
    </div>
  );
}
function Fence({ node, children }: { node?: Node; children?: ReactNode }) {
  const code = node?.children?.find((c) => c.type === "element" && c.tagName === "code");
  if (!code) return <pre>{children}</pre>;
  const cls = code.properties?.className,
    lang = (Array.isArray(cls) ? cls.map(String).find((c) => c.startsWith("language-")) : "")?.slice(9) || "";
  return <Block lang={lang} text={textOf(code).replace(/\n$/, "")} />;
}
function Block({ lang, text }: { lang: string; text: string }) {
  const { t } = useTranslation("codeTools");
  const [copied, copy] = useCopy(text);
  return (
    <div className="codeblock">
      <div className="codeblock-head">
        <span>{lang || "text"}</span>
        <button
          type="button"
          className="icon-btn"
          title={copied ? t("common:actions.copied") : t("ask.copyCode")}
          onMouseDown={(e) => e.preventDefault()}
          onClick={copy}
        >
          {copied ? <Check /> : <Copy />}
        </button>
      </div>
      <CodeLines lang={lang} text={text} />
    </div>
  );
}
