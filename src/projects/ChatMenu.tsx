// A menu of a project's chats, to go to one: the head's switcher (every chat open as a tab, in any tile, and the
// project's other chats) and a tile's list of its tabs when its strip can't show them all. The kit's .menu, floating
// over the page under the button that opened it (so a narrow tile never cuts it), kept inside the window. A find field
// when there are more than 8; the arrows move, Enter takes, Escape or a click elsewhere closes.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";

/** A chat (or the Overview) in the menu: what it's doing, its title, a quiet word at the right (its state when it isn't
 *  idle, else when it last did something); `front`: the one in front, ticked; `kind`: what the word says, for its colour. */
export interface ChatEntry {
  key: string;
  title: string;
  mark: ReactNode;
  hint: string;
  hintTitle?: string;
  kind?: string;
  front?: boolean;
}
export interface ChatGroup {
  name: string;
  note?: string;
  entries: ChatEntry[];
  /** How many are listed before the find field is needed. */ cap?: number;
}
export interface MenuFoot {
  icon: ReactNode;
  label: string;
  title?: string;
  run: () => void;
}

export function ChatMenu({
  anchor,
  right,
  label,
  groups,
  foot,
  onPick,
  onClose,
}: {
  anchor: HTMLElement;
  right?: boolean;
  label: string;
  groups: ChatGroup[];
  foot?: MenuFoot[];
  onPick: (e: ChatEntry) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("projects");
  const el = useRef<HTMLDivElement>(null),
    list = useRef<HTMLDivElement>(null),
    close = useRef(onClose);
  close.current = onClose;
  const [find, setFind] = useState("");
  const total = groups.reduce((n, g) => n + g.entries.length, 0);
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = useMemo(
    () =>
      groups.map((g) => {
        const hits = g.entries.filter((e) => words.every((w) => e.title.toLowerCase().includes(w)));
        const cut = !words.length && g.cap != null && hits.length > g.cap ? g.cap : hits.length;
        return {
          ...g,
          entries: hits.slice(0, cut),
          more: hits.length - cut,
          note: words.length ? t("chatMenu.matches", { shown: hits.length, total: g.entries.length }) : g.note,
        };
      }),
    [groups, find, t],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const flat = shown.flatMap((g) => g.entries);
  // (The keyboard starts on the first one that isn't in front already: Enter goes there.)
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      flat.findIndex((e) => !e.front),
    ),
  );
  const atNow = Math.min(at, Math.max(0, flat.length - 1));
  const take = (e?: ChatEntry) => {
    if (e) {
      onPick(e);
      close.current();
    }
  };

  useEffect(() => {
    const away = (ev: Event) => {
      const t = ev.target as Node;
      if (!el.current?.contains(t) && !anchor.contains(t)) close.current();
    };
    const gone = () => close.current();
    document.addEventListener("mousedown", away, true);
    window.addEventListener("blur", gone);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("mousedown", away, true);
      window.removeEventListener("blur", gone);
      window.removeEventListener("resize", gone);
    };
  }, [anchor]);
  // Under the button (or over it, when there's more room there), inside the window whatever its size.
  useLayoutEffect(() => {
    const m = el.current;
    if (!m) return;
    const r = anchor.getBoundingClientRect(),
      w = m.offsetWidth,
      below = window.innerHeight - r.bottom,
      upward = below < 220 && r.top > below;
    const room = Math.max(upward ? r.top - 14 : below - 14, 140);
    m.style.setProperty("--menu-room", `${room}px`);
    const x = Math.max(6, Math.min(right ? r.right - w : r.left, window.innerWidth - w - 6));
    m.style.left = `${x}px`;
    if (upward) {
      m.style.top = "";
      m.style.bottom = `${window.innerHeight - r.top + 6}px`;
    } else m.style.top = `${r.bottom + 6}px`;
    m.style.visibility = "visible";
    (m.querySelector<HTMLElement>(".menu-find") || m).focus({ preventScroll: true });
  }, [anchor, right]);
  useEffect(() => {
    list.current?.querySelector(".menu-item.at")?.scrollIntoView({ block: "nearest" });
  }, [atNow, find]);

  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close.current();
      anchor.focus({ preventScroll: true });
      return;
    }
    if (e.nativeEvent.isComposing) return;
    const n = flat.length;
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && n) {
      e.preventDefault();
      setAt((atNow + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
    } else if ((e.key === "Home" || e.key === "End") && n && e.target === e.currentTarget) {
      e.preventDefault();
      setAt(e.key === "Home" ? 0 : n - 1);
    } else if (
      e.key === "Enter" &&
      (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains("menu-find"))
    ) {
      e.preventDefault();
      take(flat[atNow]);
    }
  };

  let i = -1;
  return createPortal(
    <div
      ref={el}
      className="menu pj-switch"
      role="menu"
      aria-label={label}
      tabIndex={-1}
      style={{ visibility: "hidden" }}
      onKeyDown={keys}
    >
      {total > 8 && (
        <input
          className="menu-find"
          placeholder={t("chatMenu.find")}
          aria-label={t("chatMenu.find")}
          spellCheck={false}
          value={find}
          onChange={(e) => {
            setFind(e.target.value);
            setAt(0);
          }}
        />
      )}
      <div className="menu-list" ref={list}>
        {shown.map(
          (g) =>
            (g.entries.length > 0 || g.more > 0) && (
              <div key={g.name} className="pj-switch-group">
                <div className="menu-head">
                  <span>{g.name}</span>
                  {g.note && <small>{g.note}</small>}
                </div>
                {g.entries.map((e) => {
                  const me = ++i;
                  return (
                    <button
                      key={e.key}
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      className={`menu-item${e.front ? " on" : ""}${me === atNow ? " at" : ""}`}
                      title={e.title}
                      onMouseMove={() => {
                        if (me !== atNow) setAt(me);
                      }}
                      onClick={() => take(e)}
                    >
                      {e.mark}
                      <span className="grow">{e.title}</span>
                      {e.hint && (
                        <span className={`pj-switch-hint${e.kind ? ` ${e.kind}` : ""}`} title={e.hintTitle}>
                          {e.hint}
                        </span>
                      )}
                      {e.front ? <Check className="tick" /> : <span className="tick" />}
                    </button>
                  );
                })}
                {g.more > 0 && <div className="pj-switch-more">{t("chatMenu.more", { count: g.more })}</div>}
              </div>
            ),
        )}
        {!flat.length && <div className="menu-empty">{total ? t("chatMenu.noMatch") : t("chatMenu.empty")}</div>}
      </div>
      {foot?.map((f, k) => (
        <button
          key={f.label}
          type="button"
          role="menuitem"
          className={`menu-item foot${k ? " pj-switch-foot" : ""}`}
          title={f.title}
          onClick={() => {
            close.current();
            f.run();
          }}
        >
          {f.icon}
          <span className="grow">{f.label}</span>
        </button>
      ))}
    </div>,
    document.body,
  );
}
