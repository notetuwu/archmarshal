// The file or the lines open in the editor, as a reference that goes along with a chat's next message, as Claude
// Code's editor integration has it. While a file is open beside a chat, the message box shows a quiet chip for it
// (the file's name, and the lines when some are selected: "chat.ts:120-134"), which follows the editor and can be
// switched off with a click. "Add the file or the selection to the chat" (Alt+K, the palette, the text's menu, the
// file tree's menu, or a file dragged from the tree onto the box) adds a fixed chip instead, to the chat in front.
//
// The two sides find each other through the page, not through React: a code view (CodeSpace.tsx) says here what it
// shows (`useRefSource`), keyed by its element; a chat (ChatView.tsx, `useChatRefs`) looks for the code view its
// message box sits in. So a project's chats, which are drawn elsewhere and moved into their tiles, find it too; the
// small side chat in Mail sits in none and shows nothing.
//
// What the model gets (appended to the message, after any attached files):
//   in code mode, a line the harness passes on as it is, naming the file the way Claude Code does, so the model reads
//   it itself:   [Reference: @server/chat.ts#L120-134 (selected in the editor; read those lines in the file)]
//   in an ordinary chat, the lines' text in a fenced block under the same kind of line:
//                [Reference: server/chat.ts#L120-134 (its text is below)]
//                ```ts
//                …
//                ```
// The sent message shows each as a chip again (`splitRefs`, `SentRefs`); a click opens the file at those lines.
// A file kept from the model (the project's patterns) is never offered or sent.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { EditorView } from "@codemirror/view";
import i18n from "i18next";
import { Eye, EyeOff, FileCode, X } from "lucide-react";
import type { Editors } from "./cm";
import { baseName, getFile } from "./files";
import { fileOf } from "./ext/shared";
import { treeDragged } from "./FileTree";
import { keysOf, label, useCommands } from "../commands";
import { TextReader } from "../TextReader";
import "./css/chatref.css";

/** A file, or some of its lines, to go along with a message. */
export interface Ref {
  /** The file as the code view names it ("src/app.ts"; "[docs]/x.md" in another folder of the project). */
  path: string;
  /** The folder it's in (absolute) and its path there. */
  root: string;
  rel: string;
  /** The file as the model is told it: its path in the chat's folder, or the whole path when it's in another one. */
  file: string;
  /** The lines (from 1), when only some are meant. */
  from?: number;
  to?: number;
  /** The text the ordinary chat sends (the lines, or the file): read when the chip was added. null: it couldn't be. */
  text?: string | null;
}
/** A reference as it was sent (read back out of a message). */
export interface SentRef {
  file: string;
  from?: number;
  to?: number;
  text?: string;
}

const keyOf = (r: { file: string; from?: number; to?: number }) => `${r.file}#${r.from || ""}-${r.to || ""}`;
const linesOf = (r: { from?: number; to?: number }) =>
  r.from ? (r.to && r.to !== r.from ? `${r.from}-${r.to}` : `${r.from}`) : "";
const slash = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
/** "chat.ts:120-134" */
export const refLabel = (r: { file: string; from?: number; to?: number }) =>
  `${baseName(r.file)}${r.from ? `:${linesOf(r)}` : ""}`;
/** "server/chat.ts, lines 120–134", in the page's language (shown, never sent). */
const refWords = (r: { file: string; from?: number; to?: number }) =>
  !r.from
    ? r.file
    : r.to && r.to !== r.from
      ? i18n.t("code:chatRef.lines", { file: r.file, from: r.from, to: r.to })
      : i18n.t("code:chatRef.line", { file: r.file, line: r.from });
/** The most of a file's text an ordinary chat is sent for one reference. */
const MOST_TEXT = 100_000;
const MOST_REFS = 12;

// ---- What the model is sent ----
/** The line (and, in an ordinary chat, the text) a reference adds to a message. `auto`: it's the chip that follows
 *  the editor, not one added on purpose. */
export function refBlock(r: Ref, code: boolean, auto = false): string {
  const at = r.from ? `#L${linesOf(r)}` : "";
  if (code) {
    // (Claude Code's own way of naming a file and its lines; a path with a space in it is in quotes.)
    const name = /\s/.test(r.file) ? `"${r.file}"` : r.file;
    const note = auto
      ? r.from
        ? "selected in the editor; read those lines in the file"
        : "open in the editor; it may or may not matter here"
      : r.from
        ? "read those lines in the file"
        : "read the file";
    return `\n\n[Reference: @${name}${at} (${note})]`;
  }
  const name = /\s/.test(r.file) ? `"${r.file}"` : r.file;
  if (r.text == null) return `\n\n[Reference: ${name}${at} (its text couldn't be read)]`;
  if (r.text.length > MOST_TEXT)
    return `\n\n[Reference: ${name}${at} (too long to include here: ${r.text.split("\n").length.toLocaleString("en")} lines)]`;
  // (A fence longer than any run of backticks in the text, so the text stays as it is.)
  const fence = "`".repeat(Math.max(3, ...[...r.text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  const lang = /\.([a-z0-9]+)$/i.exec(r.file)?.[1]?.toLowerCase() || "";
  return `\n\n[Reference: ${name}${at} (${r.from ? "its text is below" : "the whole file, below"})]\n${fence}${lang}\n${r.text.replace(/\n$/, "")}\n${fence}`;
}
const SENT =
  /\n*\[Reference: @?(?:"([^"\n]+)"|([^\s\]]+?))(?:#L(\d+)(?:-(\d+))?)?(?: \([^)\n]*\))?\](?:\n(`{3,})[^\n]*\n([\s\S]*?)\n\5)?/g;
/** A sent message's text without its references, and the references. */
export function splitRefs(text: string): { said: string; refs: SentRef[] } {
  if (!text.includes("[Reference: ")) return { said: text, refs: [] };
  const refs: SentRef[] = [];
  const said = text.replace(
    SENT,
    (
      _all,
      quoted: string | undefined,
      plain: string | undefined,
      from?: string,
      to?: string,
      _f?: string,
      body?: string,
    ) => {
      refs.push({
        file: quoted || plain || "",
        ...(from ? { from: Number(from), to: Number(to || from) } : {}),
        ...(body != null ? { text: body } : {}),
      });
      return "";
    },
  );
  return { said, refs };
}

// ---- The code views on the page, and the chats ----
/** What a code view says it shows. */
interface Source {
  el: HTMLElement;
  /** The file in front with its selected lines, or null (none, or not a file of the folder). */
  now: Ref | null;
  /** The file in front is kept from the model (no chip then). */
  kept: boolean;
  /** A file of one of its folders as a reference: or why it can't be one. */
  refOf(root: string, rel: string): Ref | string;
  /** Opens a sent reference's file at its lines; false when it isn't a file of these folders. */
  open(r: SentRef): boolean;
  say(text: string, ok?: boolean): void;
}
interface Target {
  form: () => HTMLElement | null;
  add: (r: Ref) => void;
}
const sources = new Map<HTMLElement, Source>();
const targets = new Set<Target>();
let version = 0;
const listeners = new Set<() => void>();
function bump() {
  version++;
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const getVersion = () => version;
const visible = (el: HTMLElement | null) =>
  !!el && el.isConnected && (el.checkVisibility ? el.checkVisibility() : el.offsetParent !== null);
/** The code view an element sits in. */
function sourceOf(el: Element | null): Source | null {
  for (
    let at = el?.closest?.(".cs") as HTMLElement | null;
    at;
    at = at.parentElement?.closest(".cs") as HTMLElement | null
  ) {
    const s = sources.get(at);
    if (s) return s;
  }
  return null;
}
/** The chat a reference goes to: of those in the code view and shown, the one the keyboard is in, else the one in the
 *  tile with the focus (a project's chats), else the first. */
function targetIn(root: HTMLElement): Target | null {
  const shown = [...targets].filter((t) => {
    const f = t.form();
    return !!f && root.contains(f) && visible(f) && sourceOf(f)?.el === root;
  });
  const at = document.activeElement;
  return (
    shown.find((t) => t.form()!.contains(at)) ||
    shown.find((t) => t.form()!.closest(".pj-tile.focused")) ||
    shown[0] ||
    null
  );
}

/** The lines a selection covers (a selection that ends at a line's start doesn't take that line). */
function selLines(view: EditorView): { from: number; to: number } | null {
  const sel = view.state.selection.main;
  if (sel.empty) return null;
  const doc = view.state.doc,
    a = doc.lineAt(sel.from),
    b = doc.lineAt(sel.to);
  const to = b.number > a.number && sel.to === b.from ? b.number - 1 : b.number;
  return { from: a.number, to };
}

/** The code view's side (CodeSpace.tsx): what it shows, for the chats in it, and the command that adds to one. */
export function useRefSource(
  rootEl: RefObject<HTMLDivElement | null>,
  o: {
    folder: string | null;
    active: string | null;
    ready: boolean;
    cursor: unknown;
    editors: Editors | null;
    roots: { path: string; prefix: string }[];
    where: (path: string) => { root: string; rel: string };
    pathOf: (file: string) => string | null;
    hidden?: (rel: string) => boolean;
    openAt: (path: string, at?: { line: number }) => void;
    say: (text: string, ok?: boolean) => void;
  },
) {
  const live = useRef(o);
  live.current = o;
  /** A file of the view's folders as a reference. */
  const make = useCallback((root: string, rel: string, lines?: { from: number; to: number } | null): Ref | string => {
    const { folder, roots, hidden } = live.current;
    if (!folder) return i18n.t("code:chatRef.noFolder");
    if (hidden?.(rel)) return i18n.t("code:chatRef.hidden", { name: baseName(rel) });
    const x = roots.find((r) => slash(r.path).toLowerCase() === slash(root).toLowerCase());
    const main = slash(root).toLowerCase() === slash(folder).toLowerCase();
    return { path: (x?.prefix || "") + rel, root, rel, file: main ? rel : `${slash(root)}/${rel}`, ...(lines || {}) };
  }, []);
  const { folder, active, ready, cursor, editors } = o;
  // What's in front: published for the chats whenever the file, the cursor or the selection changes.
  useEffect(() => {
    const el = rootEl.current;
    if (!el) return;
    let now: Ref | null = null,
      kept = false;
    if (folder && active && ready && !active.startsWith("git:") && !active.startsWith("web:")) {
      const w = live.current.where(active),
        view = editors?.viewOf(active);
      const r = make(w.root, w.rel, view ? selLines(view) : null);
      if (typeof r === "string") kept = true;
      else now = r;
    }
    const s: Source = {
      el,
      now,
      kept,
      refOf: (root, rel) => make(root, rel),
      say: (t, ok) => live.current.say(t, ok),
      open: (r) => {
        const path = live.current.pathOf(r.file);
        if (!path) return false;
        live.current.openAt(path, r.from ? { line: r.from } : undefined);
        if (r.from) {
          // Once the file is shown, its lines are selected.
          let n = 0;
          const t = window.setInterval(() => {
            const v = live.current.editors?.viewOf(path);
            if (v && v.state.doc.lines >= r.from!) {
              clearInterval(t);
              const doc = v.state.doc,
                a = doc.line(r.from!),
                b = doc.line(Math.min(doc.lines, Math.max(r.from!, r.to || r.from!)));
              window.setTimeout(
                () =>
                  v.dispatch({
                    selection: { anchor: a.from, head: b.to },
                    effects: EditorView.scrollIntoView(a.from, { y: "center" }),
                  }),
                60,
              );
            } else if (++n > 80) clearInterval(t);
          }, 50);
        }
        return true;
      },
    };
    const was = sources.get(el);
    if (
      was &&
      was.kept === kept &&
      keyOf(was.now || { file: "" }) === keyOf(now || { file: "" }) &&
      was.now?.path === now?.path
    ) {
      sources.set(el, { ...s, now: was.now });
      return;
    }
    sources.set(el, s);
    bump();
  }, [rootEl, folder, active, ready, cursor, editors, make]);
  useEffect(() => {
    const el = rootEl.current;
    return () => {
      if (el) {
        sources.delete(el);
        bump();
      }
    };
  }, [rootEl]);

  /** Adds a reference to the chat in front, or says why it can't. */
  const give = useCallback(
    (r: Ref | string) => {
      const el = rootEl.current;
      if (typeof r === "string") return live.current.say(r);
      const t = el ? targetIn(el) : null;
      if (!t) return live.current.say(i18n.t("code:chatRef.noChat"));
      t.add(r);
    },
    [rootEl],
  );
  // The command: the editor the keyboard is in (or the file in front), with its selection.
  useCommands(rootEl, {
    "chat.addRef": () => {
      const { folder: f, active: a, editors: e, where } = live.current;
      if (!f) return false;
      const dom = (document.activeElement as HTMLElement | null)?.closest?.(".cm-editor") as HTMLElement | null;
      const inView = dom && rootEl.current?.contains(dom) ? EditorView.findFromDOM(dom) : null;
      const path = (inView && inView.state.facet(fileOf)) || a;
      const view = inView || (path ? e?.viewOf(path) : null);
      if (!path || path.startsWith("git:") || path.startsWith("web:"))
        return void live.current.say(i18n.t("code:chatRef.noFile"));
      const w = where(path),
        lines = view ? selLines(view) : null,
        r = make(w.root, w.rel, lines);
      if (typeof r !== "string")
        r.text = view
          ? lines
            ? view.state.sliceDoc(view.state.doc.line(lines.from).from, view.state.doc.line(lines.to).to)
            : view.state.doc.toString()
          : undefined;
      give(r);
    },
  });
  // The file tree's menu ("Add to the chat") asks with an event that rises to the view.
  useEffect(() => {
    const el = rootEl.current;
    if (!el) return;
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ root: string; path: string }>).detail;
      if (d?.root && d.path) give(make(d.root, d.path));
    };
    el.addEventListener("cs:chat-ref", on);
    return () => el.removeEventListener("cs:chat-ref", on);
  }, [rootEl, give, make]);
}

/** The chat's side (ChatView.tsx): the chips for the message box, what they add to a message, and dropping a file
 *  from the tree onto the box. `on`: false for the small side chat (it never sits beside an editor). */
export function useChatRefs({
  form,
  box,
  on,
  onNote,
}: {
  form: RefObject<HTMLElement | null>;
  box: RefObject<HTMLTextAreaElement | null>;
  on: boolean;
  onNote: (text: string) => void;
}) {
  useSyncExternalStore(subscribe, getVersion);
  // (Looked for again once the box is on the page: the first drawing has no element yet.)
  const [, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  const source = on ? sourceOf(form.current) : null;
  /** The chip that follows the editor is switched off (until it's switched on again). */
  const [off, setOff] = useState(false);
  const [pinned, setPinned] = useState<Ref[]>([]);
  const auto = source?.now || null;

  /** A reference added on purpose: kept (once), its text read for an ordinary chat, and the keyboard put in the box. */
  const add = useCallback(
    (r: Ref) => {
      setPinned((now) => {
        if (now.some((x) => keyOf(x) === keyOf(r))) return now;
        if (now.length >= MOST_REFS) {
          onNote(i18n.t("code:chatRef.tooMany", { count: MOST_REFS }));
          return now;
        }
        return [...now, r];
      });
      if (r.text === undefined)
        getFile(r.root, r.rel).then(
          (f) =>
            setPinned((now) =>
              now.map((x) => (keyOf(x) === keyOf(r) && x.text === undefined ? { ...x, text: f.text ?? null } : x)),
            ),
          () =>
            setPinned((now) =>
              now.map((x) => (keyOf(x) === keyOf(r) && x.text === undefined ? { ...x, text: null } : x)),
            ),
        );
      requestAnimationFrame(() => box.current?.focus());
    },
    [box, onNote],
  );
  const addNow = useRef(add);
  addNow.current = add;
  useEffect(() => {
    if (!on) return;
    const t: Target = { form: () => form.current, add: (r) => addNow.current(r) };
    targets.add(t);
    return () => {
      targets.delete(t);
    };
  }, [on, form]);

  /** What the references add to the message being sent (`code`: the harness reads the files itself). */
  const text = (code: boolean) => {
    let out = pinned.map((r) => refBlock(r, code)).join("");
    if (auto && !off && !pinned.some((r) => keyOf(r) === keyOf(auto))) {
      // (The chip that follows the editor: in an ordinary chat, its text as the editor has it now, unsaved or not.)
      out = refBlock(code ? auto : withText(auto), code, true) + out;
    }
    return out;
  };
  /** The text of the file in front, from the editor (what the chip that follows it sends in an ordinary chat). */
  const withText = (r: Ref): Ref => {
    const doms = sourceOf(form.current)?.el.querySelectorAll<HTMLElement>(".cm-editor");
    for (const d of doms || []) {
      const v = EditorView.findFromDOM(d);
      if (v && v.state.facet(fileOf) === r.path) {
        const doc = v.state.doc;
        return {
          ...r,
          text: r.from
            ? v.state.sliceDoc(doc.line(r.from).from, doc.line(Math.min(doc.lines, r.to || r.from)).to)
            : doc.toString(),
        };
      }
    }
    return { ...r, text: null };
  };

  const dragKind = "application/x-archmarshal-tree";
  const canDrop = (e: React.DragEvent) => on && !!source && e.dataTransfer.types.includes(dragKind);
  /** A file dragged from the tree onto the box: added as a reference. True: it was one (taken). */
  const drop = (e: React.DragEvent) => {
    if (!canDrop(e)) return false;
    const d = treeDragged(),
      s = source!;
    if (!d) return true;
    if (d.dir) {
      s.say(i18n.t("code:chatRef.folder"));
      return true;
    }
    const r = s.refOf(d.root, d.path);
    if (typeof r === "string") s.say(r);
    else add(r);
    return true;
  };

  const k = keysOf("chat.addRef")[0];
  const goTo = (r: Ref) => {
    if (!source?.open({ file: r.file, from: r.from, to: r.to }))
      onNote(i18n.t("code:chatRef.openError", { file: r.file }));
  };
  const chips =
    on && (pinned.length > 0 || (auto && source)) ? (
      <>
        {auto && (
          <button
            type="button"
            className={`cp-file ref auto${off ? " off" : ""}`}
            aria-pressed={!off}
            onClick={() => setOff((x) => !x)}
            title={
              off
                ? i18n.t("code:chatRef.autoOffTip", { ref: refWords(auto) })
                : `${i18n.t("code:chatRef.autoOnTip", { ref: refWords(auto) })}${k ? `\n${i18n.t("code:chatRef.pinTip", { key: label(k) })}` : ""}`
            }
          >
            <FileCode />
            <span className="cp-ref-name">{baseName(auto.path)}</span>
            {auto.from && <small>:{linesOf(auto)}</small>}
            <span className="cp-ref-eye">{off ? <EyeOff /> : <Eye />}</span>
          </button>
        )}
        {pinned.map((r) => (
          <span
            key={keyOf(r)}
            className="cp-file ref"
            role="button"
            tabIndex={0}
            title={i18n.t("code:chatRef.pinnedTip", { ref: refWords(r) })}
            onClick={() => goTo(r)}
            onKeyDown={(e) => {
              if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                goTo(r);
              }
            }}
          >
            <FileCode />
            <span className="cp-ref-name">{baseName(r.path)}</span>
            {r.from && <small>:{linesOf(r)}</small>}
            <button
              type="button"
              title={i18n.t("common:actions.remove")}
              onClick={(e) => {
                e.stopPropagation();
                setPinned((now) => now.filter((x) => x !== r));
              }}
            >
              <X />
            </button>
          </span>
        ))}
      </>
    ) : null;

  return {
    chips,
    any: !!chips,
    /** References added on purpose (a message of only those can be sent). */
    pinned: pinned.length,
    text,
    clear: () => setPinned([]),
    canDrop,
    drop,
  };
}

/** The references of a sent message, as chips: a click opens the file at its lines in the code view it's in, or (no
 *  code view, and its text went along) shows the text. */
export function SentRefs({ refs }: { refs: SentRef[] }) {
  const [reading, setReading] = useState<SentRef | null>(null);
  return (
    <>
      {refs.map((r, i) => (
        <button
          key={i}
          type="button"
          className="att-tile sent-file sent-ref"
          title={refWords(r)}
          onClick={(e) => {
            const s = sourceOf(e.currentTarget);
            if (s?.open(r)) return;
            if (r.text != null) setReading(r);
            else s?.say(i18n.t("code:chatRef.gone", { file: r.file }));
          }}
        >
          <FileCode />
          <span className="att-name">{baseName(r.file)}</span>
          {r.from ? <small>{linesOf(r)}</small> : null}
        </button>
      ))}
      {reading && <TextReader title={refWords(reading)} text={reading.text || ""} onClose={() => setReading(null)} />}
    </>
  );
}
