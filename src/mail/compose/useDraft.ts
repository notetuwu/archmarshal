// The email being written, as the compose window keeps it: its fields and files, whether it's kept under Gmail's
// Drafts (saved a while after each change, and on closing), and the commands of the message box.
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { post } from "../../api";
import { dataUrl, toText } from "./html";
import type { Attached, Draft, Kept } from "./types";

export function useDraft(first: Draft, onChange?: () => void) {
  const { t } = useTranslation("mail");
  const [d, setD] = useState<Draft>(first);
  const [files, setFiles] = useState<Attached[]>([]);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [kept, setKept] = useState(!!first.draftId);
  const [empty, setEmpty] = useState(true);
  const editor = useRef<HTMLDivElement>(null);
  const changeTimer = useRef(0),
    busyNow = useRef("");
  // What's being written now, for the saving that runs later; whether it changed since it was last kept; a save under way.
  const now = useRef({ d, files }),
    dirty = useRef(false),
    saving = useRef<Promise<unknown> | null>(null),
    timer = useRef(0);
  now.current = { d, files };
  const touched = () => {
    dirty.current = true;
    setKept(false);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      save().catch(() => {});
    }, 25_000);
    setEmpty(!editor.current?.textContent?.trim() && !editor.current?.querySelector("img"));
    clearTimeout(changeTimer.current);
    changeTimer.current = window.setTimeout(() => onChange?.(), 500);
  };
  const set = (patch: Partial<Draft>) => {
    setD((was) => ({ ...was, ...patch }));
    touched();
  };

  const run = (command: string, value?: string) => {
    editor.current?.focus();
    document.execCommand(command, false, value);
    touched();
  };
  async function attach(list: Iterable<File>) {
    const add: Attached[] = [];
    for (const f of list)
      add.push({
        name: f.name || "file",
        type: f.type || "application/octet-stream",
        size: f.size,
        data: (await dataUrl(f)).split(",")[1] || "",
      });
    const all = [...now.current.files, ...add];
    if (all.reduce((n, f) => n + f.size, 0) > 24e6) return setNote(t("compose.tooBig"));
    setFiles(all);
    touched();
  }

  /** What goes to the server: the fields, the text both plain and as written, the files. */
  const payload = () => {
    const { d: draft, files: attached } = now.current,
      el = editor.current!;
    return {
      ...draft,
      html: el.innerHTML,
      text: toText(el),
      carry: draft.carry ? { id: draft.carry.id, files: draft.carry.files.map((f) => f.n) } : undefined,
      files: attached.map(({ name, type, data }) => ({ name, type, data })),
    };
  };
  /** Keeps it under Gmail's Drafts. Its files are part of the kept draft from then on. */
  async function save(): Promise<boolean> {
    if (saving.current) await saving.current.catch(() => {});
    if (!dirty.current) return !!now.current.d.draftId;
    const sent = payload();
    if (!sent.text.trim() && !sent.subject.trim() && !sent.to.trim() && !sent.files.length && !sent.carry?.files.length)
      return false;
    dirty.current = false;
    const work = post<{ draftId: string; messageId: string; files: Kept[] }>("/api/mail/draft", sent)
      .then((r) => {
        setD((was) => ({
          ...was,
          draftId: r.draftId,
          carry: r.files.length ? { id: r.messageId, files: r.files } : undefined,
        }));
        // (Files added while it was being saved stay as they are, for the next time.)
        setFiles((all) => all.filter((f) => !sent.files.some((s) => s.data === f.data && s.name === f.name)));
        setKept(true);
        return true;
      })
      .catch((e) => {
        dirty.current = true;
        setKept(false);
        throw e;
      });
    saving.current = work;
    try {
      return await work;
    } finally {
      if (saving.current === work) saving.current = null;
    }
  }

  return {
    d,
    setD,
    files,
    setFiles,
    busy,
    setBusy,
    busyNow,
    note,
    setNote,
    kept,
    empty,
    setEmpty,
    editor,
    now,
    dirty,
    saving,
    timer,
    changeTimer,
    touched,
    set,
    run,
    attach,
    payload,
    save,
  };
}

export type DraftCore = ReturnType<typeof useDraft>;
