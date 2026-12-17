// The folder picker's state: where it is, where it was (for Back), what's in the folder, what's selected, the path
// being typed and a new folder being named; and going about, choosing, pasting a path and making a folder.
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Place } from "../../../shared/code";
import { post } from "../../api";
import { crumbsOf, getFolders, getPlaces } from "../files";
import type { Listing } from "./places";

export type Picker = ReturnType<typeof useFolderPicker>;

export function useFolderPicker(start: string | null | undefined, onPick: (folder: string) => void) {
  const { t } = useTranslation("code");
  const dialog = useRef<HTMLDialogElement>(null),
    listRef = useRef<HTMLDivElement>(null),
    pathRef = useRef<HTMLDivElement>(null),
    seq = useRef(0);
  const [places, setPlaces] = useState<Place[]>([]);
  /** The folder we're in ("": the list of places; null: not known yet), and where we were before (for Back). */
  const [at, setAt] = useState<string | null>(null),
    atRef = useRef<string | null>(null);
  const [back, setBack] = useState<string[]>([]);
  const [list, setList] = useState<Listing | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  /** The path is being typed (the text), instead of shown as the folders down to here. */
  const [typing, setTyping] = useState<string | null>(null);
  const [typeError, setTypeError] = useState("");
  /** A new folder's name is being typed. */
  const [naming, setNaming] = useState(false);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    listRef.current?.focus();
  }, []);
  // A long path shows its end: where you are.
  useEffect(() => {
    const el = pathRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [at, typing]);

  const read = useCallback((path: string) => getFolders(path, true) as Promise<Listing>, []);
  const go = useCallback(
    (path: string, remember = true) => {
      const was = atRef.current;
      if (remember && was != null && was !== path) setBack((b) => [...b, was]);
      atRef.current = path;
      setAt(path);
      setSelected("");
      setTyping(null);
      setTypeError("");
      setError("");
      setList(null);
      setNaming(false);
      const mine = ++seq.current;
      if (!path) return;
      read(path)
        .then((r) => {
          if (mine === seq.current) {
            setList(r);
            if (r.path) {
              atRef.current = r.path;
              setAt(r.path);
            }
          }
        })
        .catch((e) => {
          if (mine === seq.current) setError((e as Error).message);
        });
    },
    [read],
  );
  // The places, then the first list: the folder in use, else home.
  useEffect(() => {
    let on = true;
    getPlaces()
      .catch(() => [] as Place[])
      .then((p) => {
        if (on) {
          setPlaces(p);
          go(start || p.find((x) => x.kind === "home")?.path || p[0]?.path || "", false);
        }
      });
    return () => {
      on = false;
    };
  }, [start, go]);

  const folders =
    at === ""
      ? places.map((p) => ({ name: p.name, path: p.path, modified: undefined as number | undefined, place: p }))
      : (list?.folders || []).map((f) => ({ ...f, place: undefined as Place | undefined }));
  const files = at === "" ? [] : list?.files || [];
  const target = selected || at || "";
  const crumbs = at ? crumbsOf(at) : [];
  const up = () => {
    if (at) go(list?.parent ?? (crumbs.length > 1 ? crumbs[crumbs.length - 2].path : ""));
  };
  const goBack = () => {
    const prev = back[back.length - 1];
    if (prev == null) return;
    setBack((b) => b.slice(0, -1));
    go(prev, false);
  };
  // Which place on the left is lit: the one this folder is in (the longest place path it starts with).
  const lit = at
    ? places
        .filter((p) => at.toLowerCase().startsWith(p.path.toLowerCase()))
        .sort((a, b) => b.path.length - a.path.length)[0]?.path
    : "";
  const choose = () => {
    if (target) {
      onPick(target);
      dialog.current?.close();
    }
  };
  /** A typed or pasted path: goes there if it's a folder, else says so under the field. */
  const goTyped = (text: string) => {
    const path = text.trim().replace(/^"|"$/g, "");
    if (!path) return setTyping(null);
    setTypeError("");
    read(path)
      .then(() => go(path))
      .catch((e) => setTypeError((e as Error).message || t("folderPicker.notFound")));
  };
  const paste = async () => {
    let text = "";
    try {
      text = (await navigator.clipboard.readText()).trim();
    } catch {
      /* not allowed: typed instead */
    }
    if (text) {
      setTyping(text);
      goTyped(text);
    } else setTyping(at || "");
  };
  const makeFolder = async (name: string) => {
    setNaming(false);
    if (!name.trim() || !at) return;
    try {
      const made = await post<{ path: string }>("/api/code/mkdir", { path: at, name: name.trim() });
      const r = await read(at);
      setList(r);
      setSelected(made.path);
      requestAnimationFrame(() => listRef.current?.querySelector(".sel")?.scrollIntoView({ block: "nearest" }));
    } catch (e) {
      setError(t("fileTree.newFolder.error", { name: name.trim(), error: (e as Error).message }));
    }
    listRef.current?.focus();
  };
  return {
    t,
    dialog,
    listRef,
    pathRef,
    places,
    at,
    back,
    list,
    error,
    selected,
    setSelected,
    typing,
    setTyping,
    typeError,
    setTypeError,
    naming,
    setNaming,
    go,
    folders,
    files,
    target,
    crumbs,
    up,
    goBack,
    lit,
    choose,
    goTyped,
    paste,
    makeFolder,
  };
}
