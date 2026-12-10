// The model picker in the message box: a button with the model's name, and a menu of every model by where it comes
// from. It opens upwards when the box is at the bottom of the page, downwards when there's more room below.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, Eye, Settings, Wrench } from "lucide-react";
import type { ModelList } from "../shared/types";

interface Props { models: ModelList; value: string; onChange: (id: string) => void; onOpenSettings: () => void }

export function ModelMenu({ models, value, onChange, onOpenSettings }: Props) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(true);
  const [find, setFind] = useState("");
  const wrap = useRef<HTMLDivElement>(null);
  const picked = models.models.find((m) => m.id === value);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc, true); };
  }, [open]);
  // Whichever side has more room.
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const r = wrap.current.getBoundingClientRect();
    setUp(r.top > window.innerHeight - r.bottom);
    wrap.current.querySelector<HTMLElement>(".menu-item.on")?.scrollIntoView({ block: "nearest" });
  }, [open]);

  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = models.models.filter((m) => words.every((w) => `${m.name} ${m.provider}`.toLowerCase().includes(w)));
  const groups = [...new Set(shown.map((m) => m.providerId))];
  const pick = (id: string) => { onChange(id); setOpen(false); setFind(""); };

  return (
    <div className="menu-wrap" ref={wrap}>
      <button type="button" className={`cp-tool model-btn${open ? " open" : ""}`} onClick={() => setOpen((o) => !o)} title="The model that answers" aria-haspopup="listbox" aria-expanded={open}>
        <span>{picked?.name || "Pick a model"}</span><ChevronDown />
      </button>
      {open && (
        <div className={`menu ${up ? "up" : "down"}`} role="listbox">
          {models.models.length > 8 && (
            <input className="menu-find" autoFocus placeholder="Find a model…" value={find} onChange={(e) => setFind(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && shown[0]) { e.preventDefault(); pick(shown[0].id); } }} />
          )}
          <div className="menu-list">
            {groups.map((g) => {
              const list = shown.filter((m) => m.providerId === g);
              return (
                <div key={g}>
                  <div className="menu-head"><span>{list[0].provider}</span><small>{list[0].local ? "on this computer" : "over the internet"}</small></div>
                  {list.map((m) => (
                    <button type="button" key={m.id} role="option" aria-selected={m.id === value} className={`menu-item${m.id === value ? " on" : ""}`} onClick={() => pick(m.id)}>
                      <span className="grow">{m.name}</span>
                      {m.tools && <span className="cap" title="Can use your apps' tools"><Wrench /></span>}
                      {m.vision && <span className="cap" title="Can look at pictures"><Eye /></span>}
                      {m.id === value ? <Check className="tick" /> : <span className="tick" />}
                    </button>
                  ))}
                </div>
              );
            })}
            {!shown.length && <div className="menu-empty">{models.models.length ? "No model matches." : "No models found yet."}</div>}
          </div>
          <button type="button" className="menu-item foot" onClick={() => { setOpen(false); onOpenSettings(); }}><Settings /> <span className="grow">Models and API keys…</span></button>
        </div>
      )}
    </div>
  );
}
