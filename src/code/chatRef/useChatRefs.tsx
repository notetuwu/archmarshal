// The chat's side of references (ChatView.tsx): the chips for the message box, what they add to a message, and
// dropping a file from the tree onto the box.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { EditorView } from "@codemirror/view";
import i18n from "i18next";
import { getFile } from "../files";
import { fileOf } from "../ext/shared";
import { treeDragged } from "../FileTree";
import { MOST_REFS, keyOf, refBlock, type Ref } from "./refs";
import { getVersion, sourceOf, subscribe, targets, type Target } from "./registry";
import { RefChips } from "./RefChips";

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

  const goTo = (r: Ref) => {
    if (!source?.open({ file: r.file, from: r.from, to: r.to }))
      onNote(i18n.t("code:chatRef.openError", { file: r.file }));
  };
  const chips =
    on && (pinned.length > 0 || (auto && source)) ? (
      <RefChips auto={auto} off={off} setOff={setOff} pinned={pinned} setPinned={setPinned} goTo={goTo} />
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
