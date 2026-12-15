// The model picker in the message box: a button with the model's name, and a menu of every model by where it comes
// from. It opens upwards when the box is at the bottom of the page, downwards when there's more room below.
// Strata serves one model at a time: its other installed models are listed too, and picking one starts Strata with
// it (asked first when the running one is answering somebody). How the start goes is said above the text (StrataStart).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, Eye, Settings, Wrench } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ModelInfo, ModelList } from "../shared/types";
import { api } from "./api";
import { shortModel } from "./modelName";
import { strataLook, type StrataNow } from "./StrataStart";

interface Props { models: ModelList; value: string; onChange: (id: string) => void; onOpenSettings: () => void }

export function ModelMenu({ models, value, onChange, onOpenSettings }: Props) {
  const { t } = useTranslation("chat");
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(true);
  const [find, setFind] = useState("");
  const wrap = useRef<HTMLDivElement>(null);
  const picked = models.models.find((m) => m.id === value);
  /** Which of Strata's models runs this moment (the list the page has may be from before one was started). */
  const [served, setServed] = useState<string[] | null>(null);
  /** A Strata model that was picked while the running one is answering: asked before it's replaced. And what went wrong. */
  const [ask, setAsk] = useState<ModelInfo | null>(null);
  const [note, setNote] = useState("");
  const hasStrata = models.models.some((m) => m.providerId === "strata" && (m.starts || m.running));
  useEffect(() => {
    if (!open) { setAsk(null); setNote(""); return; }
    if (hasStrata) api<StrataNow>("/api/strata/now").then((n) => setServed(n.serving.map((s) => s.toLowerCase())), () => {});
  }, [open, hasStrata]);
  const nameIn = (m: ModelInfo) => m.id.slice(m.id.indexOf("::") + 2).toLowerCase();
  /** One of Strata's installed models that isn't the one running: picking it starts it. */
  const asleep = (m: ModelInfo) => m.providerId === "strata" && (m.starts || m.running) && (served ? !served.includes(nameIn(m)) : !!m.starts);
  const runs = (m: ModelInfo) => m.providerId === "strata" && (m.starts || m.running) && !asleep(m);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc, true); };
  }, [open]);
  // Whichever side has more room, and the room it has: the menu never leaves the window, its list shrinks and scrolls inside.
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const fit = () => {
      const menu = wrap.current!.querySelector<HTMLElement>(".menu");
      if (!menu) return;
      const r = wrap.current!.getBoundingClientRect();
      const upward = r.top > window.innerHeight - r.bottom;
      setUp(upward);
      const room = Math.max(upward ? r.top - 8 : window.innerHeight - r.bottom - 8, 120);
      menu.style.setProperty("--menu-room", `${room}px`);
      const over = r.left + menu.offsetWidth - (window.innerWidth - 8);
      menu.style.setProperty("--menu-left", over > 0 ? `${-over}px` : "0px");
    };
    fit();
    wrap.current.querySelector<HTMLElement>(".menu-item.on")?.scrollIntoView({ block: "nearest" });
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open]);

  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = models.models.filter((m) => words.every((w) => `${m.name} ${m.provider}`.toLowerCase().includes(w)));
  const groups = [...new Set(shown.map((m) => m.providerId))];
  const choose = (id: string) => { onChange(id); setOpen(false); setFind(""); };
  /** Starts Strata with this model, then it's the chat's. */
  const start = async (m: ModelInfo, force: boolean) => {
    setNote("");
    try {
      const res = await fetch("/api/strata/use", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: m.id.slice(m.id.indexOf("::") + 2), force }) });
      const d = await res.json().catch(() => null);
      if (res.status === 409 && d?.busy) { setAsk(m); return; }
      if (!res.ok) throw new Error(d?.error || `${res.status} ${res.statusText}`);
      strataLook();
      choose(m.id);
    } catch (e) { setAsk(null); setNote((e as Error).message); }
  };
  const pick = (id: string) => { const m = models.models.find((x) => x.id === id); if (m && asleep(m)) void start(m, false); else choose(id); };

  return (
    <div className="menu-wrap" ref={wrap}>
      <button type="button" className={`cp-tool model-btn${open ? " open" : ""}`} onClick={() => setOpen((o) => !o)} title={picked ? t("models.tipNow", { model: picked.name, provider: picked.provider }) : t("models.tip")} aria-haspopup="listbox" aria-expanded={open}>
        <span>{picked ? shortModel(picked.name, models.models.map((m) => m.name)) : t("models.pick")}</span><ChevronDown />
      </button>
      {open && (
        <div className={`menu ${up ? "up" : "down"}`} role="listbox">
          {models.models.length > 8 && (
            <input className="menu-find" autoFocus={!matchMedia("(pointer: coarse)").matches} placeholder={t("models.findPlaceholder")} value={find} onChange={(e) => setFind(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && shown[0]) { e.preventDefault(); pick(shown[0].id); } }} />
          )}
          <div className="menu-list">
            {groups.map((g) => {
              const list = shown.filter((m) => m.providerId === g);
              return (
                <div key={g}>
                  <div className="menu-head"><span>{list[0].provider}</span><small>{list[0].local ? t("models.local") : list[0].place === "network" ? t("models.network") : t("models.online")}</small></div>
                  {list.map((m) => (
                    <button type="button" key={m.id} role="option" aria-selected={m.id === value} className={`menu-item${m.id === value ? " on" : ""}`} onClick={() => pick(m.id)}>
                      <span className="grow">{m.name}{asleep(m) && <small className="menu-hint"> {t("models.startsWhenPicked")}</small>}</span>
                      {runs(m) && <span className="state up menu-state">{t("models.running")}</span>}
                      {m.tools && <span className="cap" title={t("models.toolsTip")}><Wrench /></span>}
                      {m.vision && <span className="cap" title={t("models.visionTip")}><Eye /></span>}
                      {m.id === value ? <Check className="tick" /> : <span className="tick" />}
                    </button>
                  ))}
                </div>
              );
            })}
            {ask && (
              <div className="menu-ask" role="alertdialog">
                <span>{t("models.busyConfirm")}</span>
                <span className="row"><button type="button" className="btn small" onClick={() => setAsk(null)}>{t("common:actions.cancel")}</button>
                  <button type="button" className="btn small primary" title={t("models.switchTip", { model: ask.name })} onClick={() => start(ask, true)}>{t("models.switch")}</button></span>
              </div>
            )}
            {note && <div className="menu-ask warn">{note}</div>}
            {!shown.length && <div className="menu-empty">{models.models.length ? t("models.noMatch") : t("models.none")}</div>}
          </div>
          <button type="button" className="menu-item foot" onClick={() => { setOpen(false); onOpenSettings(); }}><Settings /> <span className="grow">{t("models.settings")}</span></button>
        </div>
      )}
    </div>
  );
}
