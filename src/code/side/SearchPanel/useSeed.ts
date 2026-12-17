// What comes into the Search tab from elsewhere: a search asked for by another part (a window event "cs:search"
// with {query}), and, when the tab is called up from a file's text, what's selected there. Shown, the keyboard goes
// to the field.
import { useEffect, useRef, type FocusEvent, type RefObject } from "react";
import type { SideProps } from "../types";

export function useSeed({
  shown,
  editors,
  active,
  query,
  setQuery,
  queryEl,
  listEl,
  atOnce,
  searchNow,
}: Pick<SideProps, "shown" | "editors" | "active"> & {
  query: string;
  setQuery: (q: string) => void;
  queryEl: RefObject<HTMLInputElement | null>;
  listEl: RefObject<HTMLDivElement | null>;
  atOnce: RefObject<boolean>;
  searchNow: () => void;
}) {
  const now = useRef({ editors, active });
  now.current = { editors, active };
  useEffect(() => {
    const on = (e: Event) => {
      const q = (e as CustomEvent<{ query?: string }>).detail?.query;
      if (typeof q !== "string" || !q) return;
      told.current = Date.now();
      atOnce.current = true;
      setQuery(q);
      searchNow();
    };
    window.addEventListener("cs:search", on);
    return () => window.removeEventListener("cs:search", on);
  }, []);
  // Shown: the keyboard goes to the field, with what's in it selected (typing starts a new search).
  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => {
      if (!listEl.current?.contains(document.activeElement)) {
        queryEl.current?.focus();
        queryEl.current?.select();
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [shown]);
  /** The keyboard came to the field from a file's text without a click on the field (the tab's key, the palette): what's
   *  selected in that file is what is looked for. */
  const byPointer = useRef(false),
    selectAll = useRef(false);
  /** When another part last said what to look for (its word wins over the selection the field would take). */
  const told = useRef(0);
  const seed = (e: FocusEvent) => {
    const clicked = byPointer.current;
    byPointer.current = false;
    const { editors, active } = now.current;
    if (
      clicked ||
      Date.now() - told.current < 1500 ||
      !active ||
      !editors ||
      !(e.relatedTarget as Element | null)?.closest?.(".cm-editor")
    )
      return;
    const s = editors.selection(active);
    if (s.trim() && s.length <= 200 && !s.includes("\n") && s !== query) {
      atOnce.current = true;
      selectAll.current = true;
      setQuery(s);
    }
  };
  useEffect(() => {
    if (selectAll.current) {
      selectAll.current = false;
      queryEl.current?.select();
    }
  }, [query]);
  return { seed, byPointer };
}
