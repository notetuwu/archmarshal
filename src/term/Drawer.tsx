// The panel at the bottom of the window, under whatever is shown (a project, a chat, an app, anything), so a shell is
// always a keystroke away (Ctrl+`), or pulled up from the window's edge. Beside a code view it holds that view's
// problems and to-dos too (panel.ts), and stands beside its side bar, which goes down to the window's foot. Tabs are sessions on the server (server/term/): they keep running when
// the drawer is folded, the page changes or reloads, and what was in them is replayed. The + opens a menu of the
// shells found here — the one picked is remembered for the folder in use. A tab can be saved to the sidebar (an SSH
// session included) and opened from there with a click.
//
// As in VS Code: two terminals side by side (split, Ctrl+Shift+5), the drawer filling the view (maximize), tabs renamed
// with a double-click, dragged into another order, and a right-click menu on each. A tab a chat runs commands in wears
// the chat's mark (server/own/terminals/), pulsing while its command runs.
// The parts are in drawer/: the tabs' state (useTabs.ts) kept in step with the server (useDrawerSync.ts), the height
// (useDrawerSize.ts), the bar (Grip, TabStrip, DrawerActions), the split's Divider and a tab's TabMenu.
import "./panel.css";
import { type CSSProperties, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Terminal as TerminalIcon } from "lucide-react";
import type { SavedTerm, ShellInfo, TermInfo } from "../../shared/term";
import { DrawerActions } from "./drawer/DrawerActions";
import { Divider } from "./drawer/Divider";
import { Grip } from "./drawer/Grip";
import { PartSlot, PartTabs } from "./drawer/Parts";
import { TabMenu } from "./drawer/TabMenu";
import { TabStrip, type TabMenuAt } from "./drawer/TabStrip";
import { useDrawerSize } from "./drawer/useDrawerSize";
import { useDrawerSync } from "./drawer/useDrawerSync";
import { useTabs } from "./drawer/useTabs";
import { setPanel, tabShown, usePanel } from "./panel";
import { Term } from "./Term";
import type { Tab, TermHandle } from "./types";

interface Props {
  /** The folder a new terminal starts in — the view's folder when there is one (empty: home). */
  folder: string;
  /** A saved terminal to bring to the front (the sidebar asked for it), with a number that changes each ask. */
  focus: { id: string; n: number } | null;
  /** "Save this terminal…": the drawer hands the tab to App, which opens the dialog for it. */
  onSave: (tab: Tab) => void;
  /** Which saved terminals keep a password (their ids): a tab of one types it with Enter at a password question. */
  secrets: string[];
  /** The sessions on the server, as App last looked: one opened elsewhere (by a chat, server/own/terminals/, or
   *  another window) gets its tab here too. */
  sessions: TermInfo[];
  /** The terminals kept in the sidebar: the + offers them too. */
  saved: SavedTerm[];
  onOpenSaved: (t: SavedTerm) => void;
  onNewSaved: () => void;
}

export function TermDrawer({ folder, focus, onSave, secrets, sessions, saved, onOpenSaved, onNewSaved }: Props) {
  const { t: tr } = useTranslation("projects");
  const panel = usePanel(),
    tab = tabShown(panel),
    open = panel.open && tab === "terminal";
  const onClose = () => setPanel({ open: false });
  const d = useTabs(folder);
  const { tabs, panes, active, panesRef, sideRef, setSide, complain, spawn, split } = d;
  const [ratio, setRatio] = useState(() => {
    const n = Number(localStorage.getItem("term-split"));
    return n >= 0.15 && n <= 0.85 ? n : 0.5;
  });
  const [shells, setShells] = useState<ShellInfo[]>([]);
  const [menu, setMenu] = useState(false);
  const [tabMenu, setTabMenu] = useState<TabMenuAt | null>(null);
  const handles = useRef(new Map<string, TermHandle>());
  const drawer = useRef<HTMLElement>(null),
    body = useRef<HTMLDivElement>(null);
  const size = useDrawerSize(drawer);
  const { max, room, h } = size;
  useDrawerSync({ d, open, folder, focus, sessions, setShells });
  const isSplit = panes.length > 1;
  const height = !panel.open ? 0 : max && room ? room : h;
  useLayoutEffect(() => {
    setPanel({ here: true });
    return () => setPanel({ here: false });
  }, []);
  // The frame hears how much of a code view's foot the panel takes, and from where (panel.css).
  const left = panel.front?.left;
  useLayoutEffect(() => {
    const shell = drawer.current?.parentElement;
    if (!shell) return;
    shell.toggleAttribute("data-beside", left !== undefined);
    shell.style.setProperty("--panel-left", `${left ?? 0}px`);
    shell.style.setProperty("--panel-h", `${height}px`);
  }, [left, height]);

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
      className={`term-drawer${panel.open ? "" : " closed"}${panel.open && max ? " max" : ""}`}
      style={{ height: `${height}px` }}
      aria-label={tr(panel.front ? "drawer.panelAria" : "drawer.aria")}
    >
      <Grip size={size} open={panel.open} />
      <div className="term-bar">
        <PartTabs front={panel.front} tab={tab} />
        {tab === "terminal" && <TabStrip d={d} setTabMenu={setTabMenu} />}
        <DrawerActions
          {...{ d, size, shells, menu, setMenu, folder, onSave, onClose, saved, onOpenSaved, onNewSaved }}
          terminals={tab === "terminal"}
          handles={handles.current}
        />
      </div>
      <PartSlot front={panel.front} tab={tab} />
      <div className={`term-body${isSplit ? " split" : ""}`} ref={body} hidden={tab !== "terminal"}>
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
        {isSplit && <Divider ratio={ratio} setRatio={setRatio} body={body} />}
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
      {tabMenu && <TabMenu d={d} tabMenu={tabMenu} setTabMenu={setTabMenu} handles={handles.current} onSave={onSave} />}
    </section>
  );
}
