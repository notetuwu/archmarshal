// The command palette (Ctrl+Shift+P): every command that can be run where the person is, found by typing a part of
// its name, with its keys beside it; the ones used lately first. The same box lists places to pick one of (the
// references of a name, several definitions: `pick` in commands.ts). And the note at the bottom while a two-key
// shortcut waits for its second key.
import { useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  COMMANDS,
  available,
  keysOf,
  label,
  onPending,
  onPick,
  recent,
  run,
  useCommands,
  useKeysVersion,
  type CommandDef,
  type PickItem,
} from "./commands";

type Req = {
  placeholder: string;
  items: PickItem[];
  resolve: (i: PickItem | null) => void;
  find?: (query: string) => PickItem[];
};

/** How well a query fits a name: the words of the query each found in it, in order, the earlier the better; -1 when
 *  one isn't there. */
function score(query: string, text: string): number {
  const t = text.toLowerCase();
  let at = 0,
    total = 0;
  for (const w of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const i = t.indexOf(w, at);
    if (i < 0) {
      const any = t.indexOf(w);
      if (any < 0) return -1;
      total += 50 + any;
      continue;
    }
    total += i - at + (i === 0 || /\W/.test(t[i - 1]) ? 0 : 5);
    at = i + w.length;
  }
  return total;
}

export function CommandPalette() {
  const { t } = useTranslation("common");
  const [open, setOpen] = useState<null | { kind: "commands" } | ({ kind: "pick" } & Req)>(null);
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const [pending, setPending] = useState<string | null>(null);
  const dlg = useRef<HTMLDialogElement>(null),
    list = useRef<HTMLDivElement>(null);
  /** Where the keyboard was before (it goes back there, and the editor's commands work on it). */
  const back = useRef<HTMLElement | null>(null);
  useKeysVersion();
  const show = (o: NonNullable<typeof open>) => {
    if (!dlg.current?.open) back.current = document.activeElement as HTMLElement | null;
    setOpen((was) => {
      if (was?.kind === "pick") was.resolve(null);
      return o;
    });
    setQuery("");
    setAt(0);
  };
  useCommands(null, { palette: () => show({ kind: "commands" }) });
  /** A number that changes when the asker's list for what's typed does (`repick`). */
  const [again, setAgain] = useState(0);
  useEffect(() => {
    onPick(
      (r) => show({ kind: "pick", ...r }),
      () => setAgain((n) => n + 1),
    );
    onPending(setPending);
  }, []);
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  const commands = useMemo(() => {
    if (open?.kind !== "commands") return [];
    const can = COMMANDS.filter((c) => c.id !== "palette" && available(c));
    const q = query.trim();
    if (!q) {
      const rec = recent(),
        used = rec.map((id) => can.find((c) => c.id === id)).filter((c): c is CommandDef => !!c);
      return [
        ...used.map((c) => ({ c, recent: true })),
        ...can
          .filter((c) => !rec.includes(c.id))
          .sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title))
          .map((c) => ({ c, recent: false })),
      ];
    }
    // (Its name first; the other words it's known by, after.)
    return can
      .map((c) => {
        const own = score(q, `${c.category}: ${c.title}`),
          also = c.also ? score(q, c.also) : -1;
        return { c, s: own >= 0 ? own : also >= 0 ? also + 100 : -1, recent: false };
      })
      .filter((x) => x.s >= 0)
      .sort((a, b) => a.s - b.s);
  }, [open, query]);
  const picks = useMemo(() => {
    if (open?.kind !== "pick") return [];
    const q = query.trim();
    if (open.find) return open.find(q);
    return q
      ? open.items
          .map((it) => ({ it, s: score(q, `${it.label} ${it.description || ""}`) }))
          .filter((x) => x.s >= 0)
          .sort((a, b) => a.s - b.s)
          .map((x) => x.it)
      : open.items;
  }, [open, query, again]);
  const count = open?.kind === "pick" ? picks.length : commands.length;
  useEffect(() => {
    list.current?.querySelector(".menu-item.on")?.scrollIntoView({ block: "nearest" });
  }, [at, open]);

  /** Closes it; `then`: what was picked is done once the keyboard is back where it was. */
  const close = (then?: () => void) => {
    if (open?.kind === "pick") open.resolve(null);
    setOpen(null);
    const b = back.current;
    back.current = null;
    requestAnimationFrame(() => {
      if (b?.isConnected) b.focus();
      then?.();
    });
  };
  const choose = (i: number) => {
    if (open?.kind === "pick") {
      const it = picks[i];
      if (!it) return;
      const r = open.resolve;
      setOpen(null);
      back.current = null;
      r(it);
      return;
    }
    const c = commands[i]?.c;
    if (c) close(() => run(c.id));
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setAt((i) => (count ? (i + (e.key === "ArrowDown" ? 1 : -1) + count) % count : 0));
    } else if (e.key === "PageDown" || e.key === "PageUp") {
      e.preventDefault();
      setAt((i) => Math.max(0, Math.min(count - 1, i + (e.key === "PageDown" ? 10 : -10))));
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      choose(at);
    }
  };

  return (
    <>
      <dialog
        ref={dlg}
        className="dialog palette"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        {open && (
          <div className="palette-in">
            <input
              autoFocus
              className="menu-find"
              value={query}
              spellCheck={false}
              onKeyDown={keys}
              onChange={(e) => {
                setQuery(e.target.value);
                setAt(0);
              }}
              placeholder={open.kind === "pick" ? open.placeholder : t("palette.placeholder")}
              aria-label={open.kind === "pick" ? open.placeholder : t("palette.placeholder")}
            />
            <div className="menu-list palette-list" ref={list} role="listbox">
              {open.kind === "commands" &&
                commands.map(({ c, recent: r }, i) => {
                  const k = keysOf(c.id);
                  return (
                    <button
                      type="button"
                      key={c.id}
                      role="option"
                      aria-selected={i === at}
                      className={`menu-item${i === at ? " on" : ""}`}
                      onMouseMove={() => setAt(i)}
                      onClick={() => choose(i)}
                    >
                      <span className="grow">
                        <span className="palette-cat">{c.category}:</span> {c.title}
                      </span>
                      {r && i < 8 && !query.trim() && <span className="palette-note">{t("palette.recent")}</span>}
                      {k.slice(0, 1).map((x) => (
                        <kbd key={x}>{label(x)}</kbd>
                      ))}
                    </button>
                  );
                })}
              {open.kind === "pick" &&
                picks.map((it, i) => (
                  <button
                    type="button"
                    key={it.value ?? i}
                    role="option"
                    aria-selected={i === at}
                    className={`menu-item${it.plain ? "" : " palette-pick"}${i === at ? " on" : ""}`}
                    onMouseMove={() => setAt(i)}
                    onClick={() => choose(i)}
                  >
                    {it.icon}
                    <span className="grow">{it.label}</span>
                    {it.description && <span className="palette-note">{it.description}</span>}
                    {it.note && <span className="palette-note">{it.note}</span>}
                  </button>
                ))}
              {!count && (
                <div className="menu-empty">
                  {open.kind === "pick"
                    ? t("palette.noMatch")
                    : query.trim()
                      ? t("palette.noCommand")
                      : t("palette.none")}
                </div>
              )}
            </div>
          </div>
        )}
      </dialog>
      {pending && (
        <div className="toasts palette-chord">
          <div className="toast">
            <Trans t={t} i18nKey="palette.chord" values={{ keys: label(pending) }} components={{ kbd: <kbd /> }} />
          </div>
        </div>
      )}
    </>
  );
}
