// The terminal drawer: the bottom of the page, under whatever is shown (a project, a chat, an app, anything), so a
// shell is always a keystroke away (Ctrl+`). Tabs are sessions on the server (server/term.ts): they keep running when
// the drawer is folded, the page changes or reloads, and what was in them is replayed. The + opens a menu of the
// shells found here — the one picked is remembered for the folder in use. A tab can be saved to the sidebar (an SSH
// session included) and opened from there with a click.
//
// As in VS Code: two terminals side by side (split, Ctrl+Shift+5), the drawer filling the view (maximize), tabs renamed
// with a double-click, dragged into another order, and a right-click menu on each. A tab a chat runs commands in wears
// the chat's mark (server/own/terminals.ts), pulsing while its command runs.
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  Check,
  ChevronDown,
  Columns2,
  Copy,
  Eraser,
  Maximize2,
  MessageSquare,
  Minimize2,
  Pencil,
  Plus,
  Save,
  Search,
  Server,
  Terminal as TerminalIcon,
  TriangleAlert,
  X,
} from "lucide-react";
import type { ShellInfo, TermInfo } from "../../shared/term";
import { api, post } from "../api";
import { Term, type Tab, type TermHandle } from "./Term";

const stored = <T,>(key: string, or: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? or;
  } catch {
    return or;
  }
};
const H_MIN = 120,
  H_OR = 260;

interface Props {
  open: boolean;
  onClose: () => void;
  /** The folder a new terminal starts in — the view's folder when there is one (empty: home). */
  folder: string;
  /** A saved terminal to bring to the front (the sidebar asked for it), with a number that changes each ask. */
  focus: { id: string; n: number } | null;
  /** "Save this terminal…": the drawer hands the tab to App, which opens the dialog for it. */
  onSave: (tab: Tab) => void;
  /** Which saved terminals keep a password (their ids): a tab of one types it with Enter at a password question. */
  secrets: string[];
  /** The sessions on the server, as App last looked: one opened elsewhere (by a chat, server/own/terminals.ts, or
   *  another window) gets its tab here too. */
  sessions: TermInfo[];
}

const tabOf = (s: TermInfo): Tab => ({
  id: s.id,
  title: s.title,
  kind: s.kind,
  ...(s.savedId ? { savedId: s.savedId } : {}),
  ...(s.shell ? { shell: s.shell } : {}),
  folder: s.folder,
  ...(s.chat ? { chat: s.chat } : {}),
});
/** The tabs in the order the person dragged them into (kept in the browser), new ones at the end. */
const ordered = (list: Tab[]) => {
  const order: string[] = stored("term-order", []);
  return [...list].sort((a, b) => (order.indexOf(a.id) + 1 || 1e9) - (order.indexOf(b.id) + 1 || 1e9));
};
const keepOrder = (list: Tab[]) => localStorage.setItem("term-order", JSON.stringify(list.map((t) => t.id)));

export function TermDrawer({ open, onClose, folder, focus, onSave, secrets, sessions }: Props) {
  const { t: tr } = useTranslation("projects");
  const [tabs, setTabs] = useState<Tab[]>([]);
  /** What the body shows: one terminal, or two side by side (split); `side` is the one in front of the two. */
  const [panes, setPanes] = useState<string[]>([]);
  const [side, setSide] = useState(0);
  const [ratio, setRatio] = useState(() => {
    const n = Number(localStorage.getItem("term-split"));
    return n >= 0.15 && n <= 0.85 ? n : 0.5;
  });
  const [shells, setShells] = useState<ShellInfo[]>([]);
  const [menu, setMenu] = useState(false);
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null);
  const [drag, setDrag] = useState<{ id: string; before: string | null } | null>(null);
  const [note, setNote] = useState("");
  const [h, setH] = useState(() => {
    const n = Number(localStorage.getItem("term-h"));
    return n >= H_MIN && n <= 900 ? n : H_OR;
  });
  const [max, setMax] = useState(false),
    [room, setRoom] = useState(0);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const panesRef = useRef(panes);
  panesRef.current = panes;
  const sideRef = useRef(side);
  sideRef.current = side;
  const handles = useRef(new Map<string, TermHandle>());
  const menuEl = useRef<HTMLDivElement>(null);
  const drawer = useRef<HTMLElement>(null),
    body = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  const noteTimer = useRef(0);

  const active = panes[side] || "";
  const complain = (e: unknown) => {
    setNote((e as Error).message);
    clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setNote(""), 8000);
  };
  /** Brings a tab to the front: the side it's on when split, else in place of the one in front. */
  const show = (id: string) => {
    const at = panesRef.current.indexOf(id);
    if (at >= 0) {
      setSide(at);
      return;
    }
    setPanes((p) => {
      if (!p.length) return [id];
      const n = [...p];
      n[sideRef.current] = id;
      return n;
    });
  };

  /** Start a session: from a saved terminal (`savedId`), from a shell (`shell`), in a folder (given, or the one in
   *  use). `replaceId`: the tab this one takes the place of (starting a gone one again). `beside`: split, next to the
   *  one in front. */
  const spawn = async (
    def: { savedId?: string; shell?: string; folder?: string },
    remember = false,
    replaceId?: string,
    beside = false,
  ) => {
    const body: { savedId?: string; shell?: string; folder?: string } = { ...def };
    if (!body.savedId && body.folder === undefined && folder) body.folder = folder;
    try {
      const { session } = await post<{ session: TermInfo }>("/api/term", body);
      if (remember && def.shell) {
        const byFolder = stored("term-shells", {} as Record<string, string>);
        byFolder[folder] = def.shell;
        localStorage.setItem("term-shells", JSON.stringify(byFolder));
        localStorage.setItem("term-shell", def.shell);
      }
      setTabs((ts) => {
        const tab = tabOf(session),
          at = replaceId ? ts.findIndex((x) => x.id === replaceId) : -1;
        const rest = ts.filter((x) => x.id !== replaceId && x.id !== session.id);
        const next = at >= 0 ? [...rest.slice(0, at), tab, ...rest.slice(at)] : [...rest, tab];
        keepOrder(next);
        return next;
      });
      if (replaceId && panesRef.current.includes(replaceId))
        setPanes((p) => p.map((x) => (x === replaceId ? session.id : x)));
      else if (beside && panesRef.current.length) {
        setPanes((p) => [p[sideRef.current] || p[0], session.id]);
        setSide(1);
      } else show(session.id);
      setNote("");
    } catch (e) {
      complain(e);
    }
  };
  /** Split: a new terminal beside the one in front, of its shell and in its folder (or join the two back). */
  const split = () => {
    if (panesRef.current.length > 1) {
      setPanes((p) => [p[sideRef.current]]);
      setSide(0);
      return;
    }
    const now = tabsRef.current.find((x) => x.id === panesRef.current[0]);
    void spawn(now && now.kind === "local" ? { shell: now.shell, folder: now.folder } : {}, false, undefined, true);
  };

  /** Tabs closed here, so a look at the sessions taken just before the close doesn't bring one back. */
  const closed = useRef(new Set<string>());
  const close = (t: Tab) => {
    closed.current.add(t.id);
    const all = tabsRef.current,
      rest = all.filter((x) => x.id !== t.id);
    setTabs(rest);
    const p = panesRef.current;
    if (p.includes(t.id)) {
      const left = p.filter((x) => x !== t.id);
      if (left.length) {
        setPanes(left);
        setSide(0);
      } else {
        const near = rest[Math.max(0, all.findIndex((x) => x.id === t.id) - 1)];
        setPanes(near ? [near.id] : []);
        setSide(0);
      }
    }
    api(`/api/term/${t.id}`, { method: "DELETE" }).catch(() => {});
  };
  const rename = async (id: string, text: string) => {
    setRenaming(null);
    const title = text.trim(),
      was = tabsRef.current.find((x) => x.id === id);
    if (!title || !was || title === was.title) return;
    setTabs((ts) => ts.map((x) => (x.id === id ? { ...x, title } : x)));
    try {
      await api(`/api/term/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
    } catch (e) {
      setTabs((ts) => ts.map((x) => (x.id === id ? { ...x, title: was.title } : x)));
      complain(e);
    }
  };

  // The first time it's opened: the sessions that are running (from before a reload, say), and — when there are none
  // — one with the remembered shell.
  useEffect(() => {
    if (!open || opened.current) return;
    opened.current = true;
    (async () => {
      try {
        const [{ sessions }, { shells: found }] = await Promise.all([
          api<{ sessions: TermInfo[] }>("/api/term"),
          api<{ shells: ShellInfo[] }>("/api/term/shells"),
        ]);
        setShells(found);
        if (sessions.length) {
          const list = ordered(sessions.map(tabOf));
          setTabs(list);
          setPanes([list[list.length - 1].id]);
          setSide(0);
          return;
        }
        const byFolder = stored("term-shells", {} as Record<string, string>),
          last = stored("term-shell", "");
        const id = byFolder[folder] || last || found[0]?.id;
        if (id) void spawn({ shell: id });
      } catch {
        /* the note would say it; nothing else to do */
      }
    })();
  }, [open, folder]);

  // A session opened elsewhere (a chat opened it, or ran a command in a new one): its tab joins the others, behind the
  // one in front; nothing comes to the front by itself. The ones there take their names and chat marks as they are now.
  useEffect(() => {
    if (!opened.current) return;
    const fresh = sessions.filter(
      (s) => s.alive && !closed.current.has(s.id) && !tabsRef.current.some((t) => t.id === s.id),
    );
    setTabs((ts) => {
      const now = ts.map((t) => {
        const s = sessions.find((x) => x.id === t.id);
        if (!s || renaming?.id === t.id) return t;
        const n = tabOf(s);
        return n.title === t.title && JSON.stringify(n.chat) === JSON.stringify(t.chat)
          ? t
          : { ...t, title: n.title, chat: n.chat };
      });
      const add = fresh.filter((s) => !ts.some((t) => t.id === s.id)).map(tabOf);
      return add.length || now.some((t, i) => t !== ts[i]) ? [...now, ...add] : ts;
    });
    if (fresh.length && !panesRef.current.length) {
      setPanes([fresh[0].id]);
      setSide(0);
    }
  }, [sessions]);

  // A saved terminal asked for from the sidebar: its session brought to the front, or started.
  useEffect(() => {
    if (!focus) return;
    const there = tabsRef.current.find((t) => t.savedId === focus.id);
    if (there) show(there.id);
    else void spawn({ savedId: focus.id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n]);

  // The shell menu closes when it's clicked away from or Escaped; the tab's menu too, and when the window changes.
  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => {
      if (!menuEl.current?.contains(e.target as Node)) setMenu(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc, true);
    };
  }, [menu]);
  useEffect(() => {
    if (!tabMenu) return;
    const close = (ev: Event) => {
      if (ev instanceof KeyboardEvent ? ev.key === "Escape" : !(ev.target as HTMLElement).closest?.(".term-ctx"))
        setTabMenu(null);
    };
    const gone = () => setTabMenu(null);
    document.addEventListener("mousedown", close, true);
    document.addEventListener("keydown", close, true);
    window.addEventListener("blur", gone);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("mousedown", close, true);
      document.removeEventListener("keydown", close, true);
      window.removeEventListener("blur", gone);
      window.removeEventListener("resize", gone);
    };
  }, [tabMenu]);

  // Maximized: as tall as the room the drawer's place has (the page's height, less nothing), kept as the window changes.
  useLayoutEffect(() => {
    if (!max) return;
    const measure = () => setRoom(drawer.current?.parentElement?.clientHeight || window.innerHeight);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [max]);

  const remember = stored("term-shells", {} as Record<string, string>);
  const usual = remember[folder] || stored("term-shell", "");
  const shown = tabs.find((t) => t.id === active);
  const menuTab = tabMenu ? tabs.find((t) => t.id === tabMenu.id) : undefined;
  const isSplit = panes.length > 1;

  /** Where a tab stands in the body: the whole of it, one side of the split, or hidden. */
  const placeOf = (id: string): CSSProperties | null => {
    const at = panes.indexOf(id);
    if (at < 0) return null;
    if (!isSplit) return {};
    return at === 0
      ? { left: 0, width: `calc(${ratio * 100}% - 2px)` }
      : { left: `calc(${ratio * 100}% + 2px)`, right: 0 };
  };

  return (
    <section
      ref={drawer}
      className={`term-drawer${open ? "" : " closed"}${max ? " max" : ""}`}
      style={{ height: `${max && room ? room : h}px` }}
      aria-label={tr("drawer.aria")}
    >
      <div
        className="term-grip"
        title={tr("drawer.resizeTip")}
        onPointerDown={(e) => {
          e.preventDefault();
          const y0 = e.clientY,
            h0 = max && room ? room : h;
          setMax(false);
          const move = (ev: PointerEvent) =>
            setH(Math.max(H_MIN, Math.min(window.innerHeight - 140, h0 + y0 - ev.clientY)));
          const up = () => {
            removeEventListener("pointermove", move);
            removeEventListener("pointerup", up);
            setH((v) => {
              localStorage.setItem("term-h", String(v));
              return v;
            });
          };
          addEventListener("pointermove", move);
          addEventListener("pointerup", up);
        }}
        onDoubleClick={() => {
          setMax(false);
          setH(H_OR);
          localStorage.setItem("term-h", String(H_OR));
        }}
      />
      <div className="term-bar">
        <div className="term-tabs" role="tablist" aria-label={tr("drawer.tabsAria")}>
          {tabs.map((t) => {
            const inFront = panes.includes(t.id);
            return (
              <div
                key={t.id}
                role="tab"
                tabIndex={0}
                aria-selected={t.id === active}
                className={`term-tab${t.id === active ? " on" : inFront ? " beside" : ""}${drag?.before === t.id && drag.id !== t.id ? " drop" : ""}${drag?.id === t.id ? " dragging" : ""}`}
                title={tr("drawer.tabTip", { folder: t.kind === "ssh" ? t.title : t.folder })}
                draggable={renaming?.id !== t.id}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", t.id);
                  setDrag({ id: t.id, before: null });
                }}
                onDragOver={(e) => {
                  if (!drag) return;
                  e.preventDefault();
                  const r = e.currentTarget.getBoundingClientRect();
                  const i = tabs.indexOf(t);
                  const before = e.clientX < r.left + r.width / 2 ? t.id : (tabs[i + 1]?.id ?? "__end");
                  if (before !== drag.before) setDrag({ ...drag, before });
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!drag) return;
                  setTabs((ts) => {
                    const moving = ts.find((x) => x.id === drag.id);
                    if (!moving) return ts;
                    const rest = ts.filter((x) => x.id !== drag.id);
                    const at = drag.before === "__end" ? rest.length : rest.findIndex((x) => x.id === drag.before);
                    const next = [
                      ...rest.slice(0, at < 0 ? rest.length : at),
                      moving,
                      ...rest.slice(at < 0 ? rest.length : at),
                    ];
                    keepOrder(next);
                    return next;
                  });
                  setDrag(null);
                }}
                onDragEnd={() => setDrag(null)}
                onClick={() => show(t.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && e.target === e.currentTarget) show(t.id);
                  if (e.key === "F2") setRenaming({ id: t.id, text: t.title });
                }}
                onDoubleClick={() => setRenaming({ id: t.id, text: t.title })}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setTabMenu({
                    x: Math.min(e.clientX, window.innerWidth - 230),
                    y: Math.min(e.clientY, window.innerHeight - 290),
                    id: t.id,
                  });
                }}
                onMouseDown={(e) => {
                  if (e.button === 1) e.preventDefault();
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.stopPropagation();
                    close(t);
                  }
                }}
              >
                {t.kind === "ssh" ? <Server /> : <TerminalIcon />}
                {renaming?.id === t.id ? (
                  <input
                    className="term-rename"
                    autoFocus
                    value={renaming.text}
                    aria-label={tr("drawer.renameAria")}
                    maxLength={60}
                    onChange={(e) => setRenaming({ id: t.id, text: e.target.value })}
                    onClick={(e) => e.stopPropagation()}
                    onFocus={(e) => e.currentTarget.select()}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Enter") void rename(t.id, renaming.text);
                      if (e.key === "Escape") setRenaming(null);
                    }}
                    onBlur={() => void rename(t.id, renaming.text)}
                  />
                ) : (
                  <span className="grow">{t.title}</span>
                )}
                {t.chat && (
                  <span
                    className={`term-chat${t.chat.busy ? " busy" : ""}`}
                    title={tr(t.chat.busy ? "drawer.chatBusy" : "drawer.chatUsed", { chat: t.chat.title })}
                  >
                    <MessageSquare />
                  </span>
                )}
                <span
                  className="term-x"
                  role="button"
                  tabIndex={-1}
                  title={tr("drawer.closeTip")}
                  aria-label={tr("drawer.closeAria", { title: t.title })}
                  onClick={(e) => {
                    e.stopPropagation();
                    close(t);
                  }}
                >
                  <X />
                </span>
              </div>
            );
          })}
          {drag && (
            <div
              className={`term-tab-end${drag.before === "__end" ? " drop" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                if (drag.before !== "__end") setDrag({ ...drag, before: "__end" });
              }}
              onDrop={(e) => {
                e.preventDefault();
                setTabs((ts) => {
                  const moving = ts.find((x) => x.id === drag.id);
                  if (!moving) return ts;
                  const next = [...ts.filter((x) => x.id !== drag.id), moving];
                  keepOrder(next);
                  return next;
                });
                setDrag(null);
              }}
            />
          )}
        </div>
        <div className="term-acts">
          {note && (
            <span className="term-note">
              <TriangleAlert /> {note}
            </span>
          )}
          {shown && (
            <button
              className="icon-btn"
              title={tr("drawer.findTip")}
              onClick={() => handles.current.get(shown.id)?.find()}
            >
              <Search />
            </button>
          )}
          {shown && (
            <button className="icon-btn" title={tr("drawer.saveTip")} onClick={() => onSave(shown)}>
              <Save />
            </button>
          )}
          {shown && (
            <button
              className={`icon-btn${isSplit ? " on" : ""}`}
              title={tr(isSplit ? "drawer.unsplitTip" : "drawer.splitTip")}
              aria-pressed={isSplit}
              onClick={split}
            >
              <Columns2 />
            </button>
          )}
          <div className="menu-wrap" ref={menuEl}>
            <button
              className="icon-btn"
              title={tr("drawer.newTip")}
              aria-haspopup="menu"
              onClick={() => setMenu((m) => !m)}
            >
              <Plus />
            </button>
            {menu && (
              <div className="menu up term-menu" role="menu">
                {shells.map((s) => (
                  <button
                    key={s.id}
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      setMenu(false);
                      void spawn({ shell: s.id }, true);
                    }}
                  >
                    <TerminalIcon />
                    <span className="grow">{s.label}</span>
                    {s.id === usual && <Check />}
                  </button>
                ))}
                {!shells.length && <span className="menu-item quiet">{tr("drawer.noShells")}</span>}
              </div>
            )}
          </div>
          <button
            className="icon-btn"
            title={tr(max ? "drawer.restoreTip" : "drawer.maxTip")}
            aria-pressed={max}
            onClick={() => setMax((m) => !m)}
          >
            {max ? <Minimize2 /> : <Maximize2 />}
          </button>
          <button
            className="icon-btn"
            title={tr("drawer.collapseTip")}
            onClick={() => {
              setMax(false);
              onClose();
            }}
          >
            <ChevronDown />
          </button>
        </div>
      </div>
      <div className={`term-body${isSplit ? " split" : ""}`} ref={body}>
        {tabs.map((t) => {
          const place = placeOf(t.id);
          return (
            <div
              key={t.id}
              className={`term-slide${isSplit && t.id === active ? " front" : ""}`}
              hidden={!place}
              style={place || undefined}
            >
              <Term
                tab={t}
                active={open && t.id === active}
                canAuth={!!t.savedId && secrets.includes(t.savedId)}
                onNote={(text) => complain(new Error(text))}
                ref={(h) => {
                  if (h) handles.current.set(t.id, h);
                  else handles.current.delete(t.id);
                }}
                onFocus={() => {
                  const at = panesRef.current.indexOf(t.id);
                  if (at >= 0 && at !== sideRef.current) setSide(at);
                }}
                onSplit={split}
                onRestart={(tab) =>
                  void spawn({ savedId: tab.savedId, shell: tab.shell, folder: tab.folder }, false, tab.id)
                }
              />
            </div>
          );
        })}
        {isSplit && (
          <div
            className="term-divider"
            style={{ left: `calc(${ratio * 100}% - 3px)` }}
            role="separator"
            aria-orientation="vertical"
            title={tr("drawer.resizeSplitTip")}
            onPointerDown={(e) => {
              e.preventDefault();
              const box = body.current!.getBoundingClientRect();
              const move = (ev: PointerEvent) =>
                setRatio(Math.max(0.15, Math.min(0.85, (ev.clientX - box.left) / box.width)));
              const up = () => {
                removeEventListener("pointermove", move);
                removeEventListener("pointerup", up);
                setRatio((v) => {
                  localStorage.setItem("term-split", String(v));
                  return v;
                });
              };
              addEventListener("pointermove", move);
              addEventListener("pointerup", up);
            }}
            onDoubleClick={() => {
              setRatio(0.5);
              localStorage.setItem("term-split", "0.5");
            }}
          />
        )}
        {!tabs.length && (
          <div className="term-empty">
            <TerminalIcon /> {tr("drawer.empty")}{" "}
            <button className="link-btn" onClick={() => setMenu(true)}>
              <Plus /> {tr("drawer.new")}
            </button>
            <span className="muted">{tr("drawer.orSaved")}</span>
          </div>
        )}
      </div>
      {tabMenu &&
        menuTab &&
        createPortal(
          <div className="menu cs-ctx term-ctx" style={{ left: tabMenu.x, top: tabMenu.y }} role="menu">
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setTabMenu(null);
                setRenaming({ id: menuTab.id, text: menuTab.title });
              }}
            >
              <Pencil />
              <span className="grow">{tr("drawer.menu.rename")}</span>
              <span className="cap">F2</span>
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setTabMenu(null);
                show(menuTab.id);
                requestAnimationFrame(() => handles.current.get(menuTab.id)?.find());
              }}
            >
              <Search />
              <span className="grow">{tr("drawer.menu.find")}</span>
              <span className="cap">Ctrl+F</span>
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setTabMenu(null);
                void handles.current.get(menuTab.id)?.copyAll();
              }}
            >
              <Copy />
              <span className="grow">{tr("drawer.menu.copyAll")}</span>
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setTabMenu(null);
                show(menuTab.id);
                handles.current.get(menuTab.id)?.clear();
              }}
            >
              <Eraser />
              <span className="grow">{tr("drawer.menu.clear")}</span>
            </button>
            <hr />
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setTabMenu(null);
                if (panes.includes(menuTab.id) && isSplit) {
                  setPanes([menuTab.id]);
                  setSide(0);
                } else {
                  show(menuTab.id);
                  requestAnimationFrame(split);
                }
              }}
            >
              <Columns2 />
              <span className="grow">
                {tr(isSplit && panes.includes(menuTab.id) ? "drawer.menu.unsplit" : "drawer.menu.split")}
              </span>
              <span className="cap">Ctrl+Shift+5</span>
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setTabMenu(null);
                onSave(menuTab);
              }}
            >
              <Save />
              <span className="grow">{tr("drawer.menu.save")}</span>
            </button>
            <hr />
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setTabMenu(null);
                close(menuTab);
              }}
            >
              <X />
              <span className="grow">{tr("drawer.menu.close")}</span>
              <span className="cap">{tr("drawer.menu.middleClick")}</span>
            </button>
          </div>,
          document.body,
        )}
    </section>
  );
}
