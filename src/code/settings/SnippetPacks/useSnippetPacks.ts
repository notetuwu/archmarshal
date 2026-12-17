// The state of Settings' snippet packs: the packs installed, a search of Open VSX and its results, a look inside a
// pack, and installing, switching and removing one (with a note that says how it went).
import { useEffect, useRef, useState } from "react";
import { api } from "../../../api";
import { currentExtra, loadExtra, onExtra, type PackInfo } from "../../ext/snippets/store";
import { friendly, type Found, type Look } from "./packs";

export type Packs = ReturnType<typeof useSnippetPacks>;

export function useSnippetPacks() {
  const [packs, setPacks] = useState<PackInfo[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState("");
  const [found, setFound] = useState<{ total: number; results: Found[] } | null>(null);
  const [busy, setBusy] = useState<"search" | "more" | null>(null);
  const [findError, setFindError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [looks, setLooks] = useState<Record<string, Look | "loading" | { error: string }>>({});
  const [working, setWorking] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; warn?: boolean; undo?: string } | null>(null);
  const seq = useRef(0);

  const load = () => {
    setError("");
    loadExtra().then(
      (x) => setPacks(x.packs),
      (e) => setError(friendly(e)),
    );
  };
  useEffect(() => {
    load();
    return onExtra(() => setPacks(currentExtra().packs));
  }, []);
  const say = (text: string, warn = false, undo?: string) => {
    setNote({ text, warn, undo });
    if (!warn) setTimeout(() => setNote((n) => (n?.text === text ? null : n)), undo ? 8000 : 3000);
  };

  const find = (query: string, more = false) => {
    const n = ++seq.current;
    setBusy(more ? "more" : "search");
    setFindError("");
    if (!more) {
      setAsked(query);
      setOpen(null);
    }
    const offset = more && found ? found.results.length : 0;
    api<{ total: number; results: Found[] }>(
      `/api/code/x/snippets/registry?${new URLSearchParams({ q: query, offset: String(offset) })}`,
    )
      .then(
        (r) => {
          if (n === seq.current)
            setFound(
              more && found
                ? {
                    total: r.total,
                    results: [...found.results, ...r.results.filter((x) => !found.results.some((y) => y.id === x.id))],
                  }
                : r,
            );
        },
        (e) => {
          if (n === seq.current) {
            setFindError(friendly(e));
            if (!more) setFound(null);
          }
        },
      )
      .finally(() => {
        if (n === seq.current) setBusy(null);
      });
  };
  const look = (id: string) => {
    if (open === id) {
      setOpen(null);
      return;
    }
    setOpen(id);
    const had = looks[id];
    if (had && had !== "loading" && !("error" in had)) return;
    setLooks((x) => ({ ...x, [id]: "loading" }));
    api<Look>(`/api/code/x/snippets/registry/look?${new URLSearchParams({ id })}`).then(
      (l) => setLooks((x) => ({ ...x, [id]: l })),
      (e) => setLooks((x) => ({ ...x, [id]: { error: friendly(e) } })),
    );
  };
  const act = async (id: string, work: () => Promise<unknown>, done: string, undo?: string) => {
    setWorking(id);
    try {
      await work();
      say(done, false, undo);
    } catch (e) {
      say(friendly(e), true);
    } finally {
      setWorking(null);
    }
  };
  return {
    packs,
    error,
    q,
    setQ,
    asked,
    found,
    busy,
    findError,
    open,
    setOpen,
    looks,
    setLooks,
    working,
    note,
    setNote,
    load,
    find,
    look,
    act,
  };
}
