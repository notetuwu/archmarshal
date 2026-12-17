// The state of Settings' own snippets: the rows, loaded from the server and saved a moment after each change; adding,
// removing (with Undo) and bringing in a snippets file.
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LANGUAGES } from "../../ext/snippets/builtin";
import { loadOwn, saveOwn, type RawSnippets } from "../../ext/snippets/store";
import { friendly, newId, parseJsonc, rawOf, rowsOf, type Row } from "./rows";

export function useOwnSnippets() {
  const { t } = useTranslation("codeTools");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState<{ text: string; warn?: boolean } | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [gone, setGone] = useState<{ row: Row; at: number } | null>(null);
  const timer = useRef(0),
    latest = useRef<Row[]>([]),
    noteT = useRef(0);
  const pickFile = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    setError("");
    loadOwn(true).then(
      (raw) => {
        const r = rowsOf(raw);
        latest.current = r;
        setRows(r);
      },
      (e) => setError(friendly(e)),
    );
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const say = (text: string, warn = false) => {
    setNote({ text, warn });
    clearTimeout(noteT.current);
    if (!warn) noteT.current = window.setTimeout(() => setNote(null), 2500);
  };
  const save = useCallback(async () => {
    clearTimeout(timer.current);
    timer.current = 0;
    try {
      await saveOwn(rawOf(latest.current));
      say(t("common:actions.saved"));
    } catch (e) {
      say(t("snippetSettings.saveError", { error: friendly(e) }), true);
    }
  }, [t]);
  /** The list changed: shown at once, saved a moment after the last key (`now`: straight away). */
  const change = (next: Row[], now = false) => {
    latest.current = next;
    setRows(next);
    clearTimeout(timer.current);
    if (now) void save();
    else timer.current = window.setTimeout(() => void save(), 600);
  };
  // (What was typed last is saved when the page is left.)
  useEffect(
    () => () => {
      if (timer.current) void save();
      clearTimeout(noteT.current);
    },
    [save],
  );

  const edit = (id: number, patch: Partial<Row>) =>
    change((rows || []).map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const add = () => {
    // (A new one that's still empty is the one to fill in: not a second.)
    const blank = (rows || []).find((r) => !r.prefix.trim() && !r.body.trim() && !r.description.trim());
    if (blank) {
      setOpen(blank.id);
      setQuery("");
      setTimeout(() => document.querySelector<HTMLInputElement>(".snip-edit input")?.focus());
      return;
    }
    const r: Row = { id: newId(), name: "", prefix: "", description: "", scope: "", body: "" };
    latest.current = [r, ...(rows || [])];
    setRows(latest.current);
    setOpen(r.id);
    setQuery("");
  };
  const remove = (r: Row) => {
    const at = (rows || []).indexOf(r);
    setGone({ row: r, at });
    if (open === r.id) setOpen(null);
    change(
      (rows || []).filter((x) => x !== r),
      true,
    );
  };
  const undo = () => {
    if (!gone) return;
    const next = [...(rows || [])];
    next.splice(Math.min(gone.at, next.length), 0, gone.row);
    setGone(null);
    change(next, true);
  };
  const bringIn = async (file: File) => {
    try {
      const raw = parseJsonc(await file.text());
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(t("snippetSettings.notSnippets"));
      const got = rowsOf(
        Object.fromEntries(
          Object.entries(raw as RawSnippets).filter(
            ([, s]) => s && typeof s === "object" && s.prefix != null && s.body != null,
          ),
        ),
      );
      if (!got.length) throw new Error(t("snippetSettings.noSnippets"));
      // (A language's own file in VS Code, "python.json", is for that language.)
      const lang = /^([a-z]+)\.json$/i.exec(file.name)?.[1].toLowerCase();
      if (lang && LANGUAGES.includes(lang)) for (const r of got) r.scope ||= lang;
      const names = new Set(got.map((r) => r.name));
      change([...got, ...(rows || []).filter((r) => !names.has(r.name))], true);
      say(t("snippetSettings.importedToast", { count: got.length, file: file.name }));
    } catch (e) {
      say(t("snippetSettings.importError", { file: file.name, error: (e as Error).message }), true);
    }
  };

  const q = query.trim().toLowerCase();
  const shown = (rows || []).filter(
    (r) => !q || r.id === open || `${r.prefix} ${r.description} ${r.scope}`.toLowerCase().includes(q),
  );
  return {
    rows,
    error,
    note,
    open,
    setOpen,
    query,
    setQuery,
    gone,
    pickFile,
    load,
    edit,
    add,
    remove,
    undo,
    bringIn,
    shown,
  };
}
