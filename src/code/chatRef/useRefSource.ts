// The code view's side of references (CodeSpace.tsx): what it shows, told to the chats in it, and the command and the
// file tree's menu that add a file or lines to one.
import { useCallback, useEffect, useRef, type RefObject } from "react";
import { EditorView } from "@codemirror/view";
import i18n from "i18next";
import type { Editors } from "../cm";
import { baseName } from "../files";
import { fileOf } from "../ext/shared";
import { useCommands } from "../../commands";
import { keyOf, slash, type Ref } from "./refs";
import { bump, sources, targetIn, type Source } from "./registry";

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
