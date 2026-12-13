// Settings → When it opens: what shows when Archmarshal is opened in a new tab or window (src/start.ts decides, an
// address that names a place and a reload coming first). Kept with the server's settings, so it follows the person
// to another browser and to the desktop window; "where I left off" is each browser's own.
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import type { AppInfo, SettingsView, StartSettings } from "../shared/types";
import { put } from "./api";
import { Projects } from "./projects/runs";
import "./code/css/inlineai.css";

const SHOW: [StartSettings["show"], string, string][] = [
  ["new", "A new chat", "An empty chat, ready to write in (as it always was)."],
  ["last", "Where I left off", "The page that was open last in this browser: a chat, a project with its chats and files as you left them, an app, Search."],
  ["project", "A project", "One project, with its chats and files as you left them."],
  ["app", "An app", "One of the apps, already open."],
];

/** The apps that have a page to open with (Mail among them). */
export const openableApps = (apps: AppInfo[]) => apps.filter((a) => a.enabled && a.id !== "skills" && (a.id === "mail" || !!a.frameUrl || !a.running));

export function StartSetting({ brand, start, apps, onSaved, onNote }: { brand: string; start: StartSettings; apps: AppInfo[]; onSaved: (s: SettingsView) => void; onNote: (note: string) => void }) {
  const [now, setNow] = useState(start);
  const { projects } = useContext(Projects);
  const choices = openableApps(apps);
  const save = async (patch: Partial<StartSettings>) => {
    setNow((s) => ({ ...s, ...patch }));
    onNote("Saving…");
    try { onSaved(await put<SettingsView>("/api/settings", { start: patch })); onNote("Saved"); }
    catch (e) { onNote((e as Error).message); }
  };
  // (Picking "A project" or "An app" with none chosen yet takes the one used last, so it's never left at nothing.)
  const show = (v: StartSettings["show"]) => {
    const recent = [...projects].sort((a, b) => b.updatedAt - a.updatedAt)[0];
    save({ show: v, ...(v === "project" && !projects.some((p) => p.id === now.project) && recent ? { project: recent.id } : {}), ...(v === "app" && !choices.some((a) => a.id === now.app) && choices[0] ? { app: choices[0].id } : {}) });
  };
  const about = SHOW.find(([v]) => v === now.show)![2];
  const goneProject = now.show === "project" && now.project && projects.length > 0 && !projects.some((p) => p.id === now.project);
  const goneApp = now.show === "app" && now.app && apps.length > 0 && !choices.some((a) => a.id === now.app);
  return (
    <div className="box ai-set">
      <div className="row">
        <span title={`What shows when ${brand} is opened in a new tab or window. A reload stays where it was, and a link to a chat, a project or an app opens that.`}>When {brand} opens, show</span>
        <div className="seg">
          {SHOW.map(([v, label, tip]) => <button key={v} type="button" className={now.show === v ? "on" : ""} title={tip} onClick={() => show(v)}>{label}</button>)}
        </div>
      </div>
      {(now.show === "project" || now.show === "app") && (
        <div className="ai-set-rows">
          <div className="ai-set-row">
            <span>{now.show === "project" ? "Which project" : "Which app"}</span>
            {now.show === "project"
              ? <Pick what="project" value={now.project} items={[...projects].sort((a, b) => b.updatedAt - a.updatedAt).map((p) => ({ id: p.id, name: p.name, note: p.folder }))} onChange={(project) => save({ project })} empty="No projects yet. Make one from the left bar." />
              : <Pick what="app" value={now.app} items={choices.map((a) => ({ id: a.id, name: a.name, note: a.running ? "" : "not running now" }))} onChange={(app) => save({ app })} empty="No apps are set up. Add one under Apps." />}
          </div>
        </div>
      )}
      <span className="muted small">{about}{now.show === "last" ? " Never Settings, nor a chat that's been deleted since." : ""}</span>
      {(goneProject || goneApp) && <span className="muted small">That {goneProject ? "project" : "app"} isn't there anymore, so a new chat opens until you pick another.</span>}
      {now.show === "project" && !projects.length && <span className="muted small">There are no projects yet, so a new chat opens until there is one.</span>}
      <span className="muted small">A reload stays where it was, and a link to a chat, a project or an app opens that.</span>
    </div>
  );
}

/** A picker of one thing out of a list: the model menu's button and `.menu` (docs/ui.md, "Use this same menu for any
 *  other prominent picker"). */
function Pick({ what, value, items, onChange, empty }: { what: string; value: string; items: { id: string; name: string; note?: string }[]; onChange: (id: string) => void; empty: string }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [find, setFind] = useState("");
  const wrap = useRef<HTMLDivElement>(null);
  const picked = items.find((x) => x.id === value);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    // (Escape closes the menu, not the settings window it's in.)
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); setOpen(false); wrap.current?.querySelector("button")?.focus(); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc, true); };
  }, [open]);
  // Whichever side has more room, and the room it has: the list shrinks and scrolls inside.
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const menu = wrap.current.querySelector<HTMLElement>(".menu");
    if (!menu) return;
    const r = wrap.current.getBoundingClientRect(), box = (wrap.current.closest(".set-body") || document.documentElement).getBoundingClientRect();
    const above = r.top - box.top, below = box.bottom - r.bottom, upward = above > below;
    setUp(upward);
    menu.style.setProperty("--menu-room", `${Math.max((upward ? above : below) - 8, 120)}px`);
    wrap.current.querySelector<HTMLElement>(".menu-item.on")?.scrollIntoView({ block: "nearest" });
  }, [open]);
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = items.filter((x) => words.every((w) => `${x.name} ${x.note || ""}`.toLowerCase().includes(w)));
  const choose = (id: string) => { onChange(id); setOpen(false); setFind(""); wrap.current?.querySelector("button")?.focus(); };
  const arrows = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const list = [...(wrap.current?.querySelectorAll<HTMLElement>(".menu-item") || [])];
    if (!list.length) return;
    e.preventDefault();
    const at = list.indexOf(document.activeElement as HTMLElement);
    list[(at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + list.length) % list.length].focus();
  };
  return (
    <div className="menu-wrap ai-model-wrap" ref={wrap} onKeyDown={arrows}>
      <button type="button" className={`btn ai-model${open ? " open" : ""}`} onClick={() => setOpen((o) => !o)} title={`The ${what} that shows when it opens`} aria-haspopup="listbox" aria-expanded={open}>
        <span>{picked?.name || `Pick a${what === "app" ? "n" : ""} ${what}`}</span><ChevronDown />
      </button>
      {open && (
        <div className={`menu ${up ? "up" : "down"}`} role="listbox">
          {items.length > 8 && <input className="menu-find" autoFocus placeholder={`Find a${what === "app" ? "n" : ""} ${what}…`} value={find} onChange={(e) => setFind(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && shown[0]) { e.preventDefault(); choose(shown[0].id); } }} />}
          <div className="menu-list">
            {shown.map((x) => (
              <button type="button" key={x.id} role="option" aria-selected={x.id === value} className={`menu-item${x.id === value ? " on" : ""}`} onClick={() => choose(x.id)} title={x.note || undefined}>
                <span className="grow">{x.name}{x.note && <small className="menu-hint"> {x.note}</small>}</span>
                {x.id === value ? <Check className="tick" /> : <span className="tick" />}
              </button>
            ))}
            {!shown.length && <div className="menu-empty">{items.length ? `No ${what} by that name.` : empty}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
