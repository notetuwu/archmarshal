// The terminal drawer: the bottom of the page, under whatever is shown (a project, a chat, an app, anything), so a
// shell is always a keystroke away (Ctrl+`). Tabs are sessions on the server (server/term.ts): they keep running when
// the drawer is folded, the page changes or reloads, and what was in them is replayed. The + opens a menu of the
// shells found here — the one picked is remembered for the folder in use. A tab can be saved to the sidebar (an SSH
// session included) and opened from there with a click.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, Plus, Save, Server, Terminal as TerminalIcon, TriangleAlert, X } from "lucide-react";
import type { ShellInfo, TermInfo } from "../../shared/term";
import { api, post } from "../api";
import { Term, type Tab } from "./Term";

const stored = <T,>(key: string, or: T): T => { try { return JSON.parse(localStorage.getItem(key) || "null") ?? or; } catch { return or; } };
const H_MIN = 120, H_OR = 260;

interface Props {
  open: boolean; onClose: () => void;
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

const tabOf = (s: TermInfo): Tab => ({ id: s.id, title: s.title, kind: s.kind, ...(s.savedId ? { savedId: s.savedId } : {}), ...(s.shell ? { shell: s.shell } : {}), folder: s.folder });

export function TermDrawer({ open, onClose, folder, focus, onSave, secrets, sessions }: Props) {
  const { t: tr } = useTranslation("projects");
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [active, setActive] = useState("");
  const [shells, setShells] = useState<ShellInfo[]>([]);
  const [menu, setMenu] = useState(false);
  const [note, setNote] = useState("");
  const [h, setH] = useState(() => { const n = Number(localStorage.getItem("term-h")); return n >= H_MIN && n <= 900 ? n : H_OR; });
  const tabsRef = useRef(tabs); tabsRef.current = tabs;
  const menuEl = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  const noteTimer = useRef(0);

  const complain = (e: unknown) => { setNote((e as Error).message); clearTimeout(noteTimer.current); noteTimer.current = window.setTimeout(() => setNote(""), 8000); };

  /** Start a session: from a saved terminal (`savedId`), from a shell (`shell`), in a folder (given, or the one in
   *  use). `replaceId`: the tab this one takes the place of (starting a gone one again). */
  const spawn = async (def: { savedId?: string; shell?: string; folder?: string }, remember = false, replaceId?: string) => {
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
      setTabs((ts) => [...ts.filter((x) => x.id !== replaceId && x.id !== session.id), tabOf(session)]);
      setActive(session.id);
      setNote("");
    } catch (e) { complain(e); }
  };

  /** Tabs closed here, so a look at the sessions taken just before the close doesn't bring one back. */
  const closed = useRef(new Set<string>());
  const close = (t: Tab) => {
    closed.current.add(t.id);
    const rest = tabsRef.current.filter((x) => x.id !== t.id);
    setTabs(rest);
    if (active === t.id) setActive(rest.length ? rest[Math.max(0, tabsRef.current.findIndex((x) => x.id === t.id) - 1)].id : "");
    api(`/api/term/${t.id}`, { method: "DELETE" }).catch(() => {});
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
        if (sessions.length) { setTabs(sessions.map(tabOf)); setActive(sessions[sessions.length - 1].id); return; }
        const byFolder = stored("term-shells", {} as Record<string, string>), last = stored("term-shell", "");
        const id = byFolder[folder] || last || found[0]?.id;
        if (id) void spawn({ shell: id });
      } catch { /* the note would say it; nothing else to do */ }
    })();
  }, [open, folder]);

  // A session opened elsewhere (a chat opened it, or ran a command in a new one): its tab joins the others, behind the
  // one in front; nothing comes to the front by itself.
  useEffect(() => {
    if (!opened.current) return;
    const fresh = sessions.filter((s) => s.alive && !closed.current.has(s.id) && !tabsRef.current.some((t) => t.id === s.id));
    if (!fresh.length) return;
    setTabs((ts) => [...ts, ...fresh.filter((s) => !ts.some((t) => t.id === s.id)).map(tabOf)]);
    setActive((a) => a || fresh[0].id);
  }, [sessions]);

  // A saved terminal asked for from the sidebar: its session brought to the front, or started.
  useEffect(() => {
    if (!focus) return;
    const there = tabsRef.current.find((t) => t.savedId === focus.id);
    if (there) setActive(there.id);
    else void spawn({ savedId: focus.id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n]);

  // The shell menu closes when it's clicked away from or Escaped.
  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => { if (!menuEl.current?.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("pointerdown", away, true); document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", esc, true); };
  }, [menu]);

  const remember = stored("term-shells", {} as Record<string, string>);
  const usual = remember[folder] || stored("term-shell", "");
  const shown = tabs.find((t) => t.id === active);

  return (
    <section className={`term-drawer${open ? "" : " closed"}`} style={{ height: `${h}px` }} aria-label={tr("drawer.aria")}>
      <div className="term-grip" title={tr("drawer.resizeTip")}
        onPointerDown={(e) => {
          e.preventDefault();
          const y0 = e.clientY, h0 = h;
          const move = (ev: PointerEvent) => setH(Math.max(H_MIN, Math.min(window.innerHeight - 140, h0 + y0 - ev.clientY)));
          const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); setH((v) => { localStorage.setItem("term-h", String(v)); return v; }); };
          addEventListener("pointermove", move); addEventListener("pointerup", up);
        }}
        onDoubleClick={() => { setH(H_OR); localStorage.setItem("term-h", String(H_OR)); }} />
      <div className="term-bar">
        <div className="term-tabs" role="tablist" aria-label={tr("drawer.tabsAria")}>
          {tabs.map((t) => (
            <div key={t.id} role="tab" tabIndex={0} aria-selected={t.id === active} className={`term-tab${t.id === active ? " on" : ""}`} title={tr("drawer.tabTip", { folder: t.folder })}
              onClick={() => setActive(t.id)} onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) setActive(t.id); }}
              onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }}
              onAuxClick={(e) => { if (e.button === 1) { e.stopPropagation(); close(t); } }}>
              {t.kind === "ssh" ? <Server /> : <TerminalIcon />}
              <span className="grow">{t.title}</span>
              <span className="term-x" role="button" tabIndex={-1} title={tr("drawer.closeTip")} aria-label={tr("drawer.closeAria", { title: t.title })}
                onClick={(e) => { e.stopPropagation(); close(t); }}><X /></span>
            </div>
          ))}
        </div>
        <div className="term-acts">
          {note && <span className="term-note"><TriangleAlert /> {note}</span>}
          {shown && <button className="icon-btn" title={tr("drawer.saveTip")} onClick={() => onSave(shown)}><Save /></button>}
          <div className="menu-wrap" ref={menuEl}>
            <button className="icon-btn" title={tr("drawer.newTip")} aria-haspopup="menu" onClick={() => setMenu((m) => !m)}><Plus /></button>
            {menu && (
              <div className="menu up term-menu" role="menu">
                {shells.map((s) => (
                  <button key={s.id} className="menu-item" role="menuitem" onClick={() => { setMenu(false); void spawn({ shell: s.id }, true); }}>
                    <TerminalIcon /><span className="grow">{s.label}</span>{s.id === usual && <Check />}
                  </button>
                ))}
                {!shells.length && <span className="menu-item quiet">{tr("drawer.noShells")}</span>}
              </div>
            )}
          </div>
          <button className="icon-btn" title={tr("drawer.collapseTip")} onClick={onClose}><ChevronDown /></button>
        </div>
      </div>
      <div className="term-body">
        {tabs.map((t) => (
          <div key={t.id} className="term-slide" hidden={t.id !== active}>
            <Term tab={t} active={open && t.id === active} canAuth={!!t.savedId && secrets.includes(t.savedId)} onNote={(text) => complain(new Error(text))}
              onRestart={(tab) => void spawn({ savedId: tab.savedId, shell: tab.shell, folder: tab.folder }, false, tab.id)} />
          </div>
        ))}
        {!tabs.length && (
          <div className="term-empty">
            <TerminalIcon /> {tr("drawer.empty")} <button className="link-btn" onClick={() => setMenu(true)}><Plus /> {tr("drawer.new")}</button>
            <span className="muted">{tr("drawer.orSaved")}</span>
          </div>
        )}
      </div>
    </section>
  );
}