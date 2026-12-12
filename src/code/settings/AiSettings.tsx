// Settings → Code editor → Suggestions as you type: whether a model suggests what comes next in the editor
// (../ext/inlineAi.ts), which model, how long it waits after the last key, and how much it may suggest. Off until
// switched on here; everything is saved as it's changed (the server keeps it, server/code/complete.ts).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, TriangleAlert } from "lucide-react";
import type { ModelInfo, ModelList } from "../../../shared/types";
import { api } from "../../api";
import { keysOf, label, useKeysVersion } from "../../commands";
import { loadSuggest, setSuggest, useSuggest, type SuggestSize } from "../ext/inlineAi-store";
import "../css/inlineai.css";

const DELAYS: [ms: number, name: string, about: string][] = [
  [200, "At once", "A fifth of a second after the last key: suggestions keep up with you, and the model is asked most often"],
  [400, "Short", "Two fifths of a second after the last key"],
  [800, "A pause", "Most of a second after the last key: asked only when you stop for a moment"],
  [1500, "Long", "A second and a half after the last key: asked rarely, which suits a slow model or one that's paid by use"],
];
const SIZES: [id: SuggestSize, name: string, about: string][] = [
  ["line", "A line", "The rest of the line you're writing: the quickest"],
  ["lines", "A few lines", "The statement or small block you're writing, six lines at most"],
  ["block", "A block", "A whole function or block, about twenty lines at most: takes the longest"],
];

export function AiSettings() {
  const { settings: s, loaded, unread } = useSuggest();
  const [models, setModels] = useState<ModelList | null>(null);
  const [failed, setFailed] = useState("");
  const [note, setNote] = useState("");
  useKeysVersion();
  useEffect(() => {
    void loadSuggest();
    api<ModelList>("/api/models").then(setModels, (e) => setFailed((e as Error).message));
  }, []);
  const change = (patch: Parameters<typeof setSuggest>[0]) => { setNote(""); void setSuggest(patch).then((err) => setNote(err ? `That wasn't saved: ${err}` : "")); };
  const picked = models?.models.find((m) => m.id === s.model);
  const name = s.model.slice(s.model.indexOf("::") + 2);
  const askKey = keysOf("editor.aiSuggest")[0];
  /** Switching on without a model picked takes the first one on this computer that's ready, when there is one. */
  const flip = (on: boolean) => {
    const first = on && !s.model ? models?.models.find((m) => m.local && !m.starts) : undefined;
    change(first ? { on, model: first.id } : { on });
  };
  if (!loaded && unread) return <div className="box ai-set"><span className="ai-set-warn"><TriangleAlert />What you chose for suggestions couldn't be read: {unread}</span><div><button type="button" className="btn" onClick={() => void loadSuggest()} title="Ask the server again for what you chose">Try again</button></div></div>;
  if (!loaded) return <div className="box"><span className="muted">Looking up what you chose…</span></div>;
  return (
    <div className="box ai-set">
      <label className="check"><input type="checkbox" checked={s.on} onChange={(e) => flip(e.target.checked)} /> Suggest what comes next as I type</label>
      <span className="muted small">A moment after you stop typing, the model's idea of what comes next shows after the cursor in quiet letters. Tab takes it, Escape drops it, Ctrl+Right takes its next word.{askKey ? ` ${label(askKey)} asks for one right now, switched on or not.` : ""}</span>
      <label className="check" title="Off: a suggestion only comes when the model is already running (one a chat is using, say), and nothing is started for it. On: the model is loaded or started when a suggestion is asked for, which takes a while and its share of the graphics card's memory; with Strata, which runs one model at a time, that replaces the model it was running."><input type="checkbox" checked={s.wake} onChange={(e) => change({ wake: e.target.checked })} /> Start the model when it isn't running</label>
      <span className="muted small">{s.wake ? "Typing may load or start the model picked below." : "Suggestions never start a model: they come only while the one picked below is already running."}</span>
      <div className="ai-set-rows">
        <div className="ai-set-row">
          <span>Model</span>
          <ModelPick models={models} failed={failed} value={s.model} onChange={(model) => change({ model })} />
        </div>
        <div className="ai-set-row">
          <span>Waits after the last key</span>
          <div className="seg" role="group" aria-label="How long it waits after the last key">
            {DELAYS.map(([ms, n, about]) => <button type="button" key={ms} className={s.delay === ms ? "on" : ""} aria-pressed={s.delay === ms} title={about} onClick={() => change({ delay: ms })}>{n}</button>)}
          </div>
        </div>
        <div className="ai-set-row">
          <span>Suggests at most</span>
          <div className="seg" role="group" aria-label="How much it suggests at most">
            {SIZES.map(([id, n, about]) => <button type="button" key={id} className={s.size === id ? "on" : ""} aria-pressed={s.size === id} title={about} onClick={() => change({ size: id })}>{n}</button>)}
          </div>
        </div>
      </div>
      {note && <span className="ai-set-warn"><TriangleAlert />{note}</span>}
      {s.on && !s.model && <span className="ai-set-warn"><TriangleAlert />Pick a model: without one there's nothing to ask.</span>}
      {s.model && models && !picked && <span className="ai-set-warn"><TriangleAlert />{name} isn't among the models that answer right now. Suggestions come once it's back, or pick another.</span>}
      {picked && !picked.local && picked.providerId !== "claude-code" && <span className="ai-set-warn"><TriangleAlert />{picked.name} runs over the internet: the code around your cursor goes to {picked.provider} each time a suggestion is asked for.</span>}
      {picked?.providerId === "claude-code" && <span className="ai-set-warn"><TriangleAlert />{picked.name} runs over the internet through Claude Code, which starts afresh for every suggestion: each one sends the code around your cursor, takes several seconds and counts against your Claude plan. It suits asking by hand{askKey ? ` (${label(askKey)})` : ""} better than suggestions as you type.</span>}
      {picked?.starts && <span className="ai-set-warn"><TriangleAlert />Strata isn't running {picked.name} right now. A suggestion never starts a model: they come while a chat has it running.</span>}
      <span className="muted small">The model gets the text around the cursor and the file's name. A file kept from the model (a project's settings) is never sent. A small model made for code on this computer answers fastest.{picked?.providerId === "ollama" ? " Ollama loads it for the first suggestion if it isn't loaded yet, which takes a moment." : ""}</span>
    </div>
  );
}

/** The model that suggests: a menu of every model by where it comes from, as the message box has (ModelMenu.tsx).
 *  Picking one here never starts it. Also the model of other features (`what` names the feature, `none` is the first
 *  entry, for "" when the feature has a default of its own: GitSettings.tsx). */
export function ModelPick({ models, failed, value, onChange, what = "suggestions", about = "The model that's asked for suggestions. A small one made for code on this computer answers fastest.", none }: { models: ModelList | null; failed: string; value: string; onChange: (id: string) => void; what?: string; about?: string; none?: string }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [find, setFind] = useState("");
  const wrap = useRef<HTMLDivElement>(null);
  const all = models?.models || [];
  const picked = all.find((m) => m.id === value);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    // (Escape closes the menu, not the settings window it's in.)
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); setOpen(false); wrap.current?.querySelector("button")?.focus(); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc, true); };
  }, [open]);
  // Whichever side has more room, and the room it has: the menu's list shrinks and scrolls inside.
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const fit = () => {
      const menu = wrap.current!.querySelector<HTMLElement>(".menu");
      if (!menu) return;
      const r = wrap.current!.getBoundingClientRect(), box = (wrap.current!.closest(".set-body") || document.documentElement).getBoundingClientRect();
      const above = r.top - box.top, below = box.bottom - r.bottom, upward = above > below;
      setUp(upward);
      menu.style.setProperty("--menu-room", `${Math.max((upward ? above : below) - 8, 120)}px`);
    };
    fit();
    wrap.current.querySelector<HTMLElement>(".menu-item.on")?.scrollIntoView({ block: "nearest" });
    // (The settings scrolling under the open menu changes the room too.)
    const body = wrap.current.closest(".set-body");
    window.addEventListener("resize", fit);
    body?.addEventListener("scroll", fit, { passive: true });
    return () => { window.removeEventListener("resize", fit); body?.removeEventListener("scroll", fit); };
  }, [open]);

  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = all.filter((m) => words.every((w) => `${m.name} ${m.provider}`.toLowerCase().includes(w)));
  const groups = [...new Set(shown.map((m) => m.providerId))];
  const choose = (id: string) => { onChange(id); setOpen(false); setFind(""); wrap.current?.querySelector("button")?.focus(); };
  /** The arrows go through the entries, from the find field too. */
  const arrows = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [...(wrap.current?.querySelectorAll<HTMLElement>(".menu-item") || [])];
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + items.length) % items.length].focus();
  };
  const hint = (m: ModelInfo) => (m.starts ? "not running now" : "");
  return (
    <div className="menu-wrap ai-model-wrap" ref={wrap} onKeyDown={arrows}>
      <button type="button" className={`btn ai-model${open ? " open" : ""}`} onClick={() => setOpen((o) => !o)} title={about} aria-label={`Model for ${what}: ${picked?.name || (value ? value.slice(value.indexOf("::") + 2) : none || "none picked")}`} aria-haspopup="listbox" aria-expanded={open}>
        <span>{picked?.name || (value ? value.slice(value.indexOf("::") + 2) : none || "Pick a model")}</span><ChevronDown />
      </button>
      {open && (
        <div className={`menu ${up ? "up" : "down"}`} role="listbox">
          {all.length > 8 && (
            <input className="menu-find" autoFocus placeholder="Find a model…" value={find} onChange={(e) => setFind(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && shown[0]) { e.preventDefault(); choose(shown[0].id); } }} />
          )}
          <div className="menu-list">
            {none && !words.length && (
              <button type="button" role="option" aria-selected={!value} className={`menu-item${!value ? " on" : ""}`} onClick={() => choose("")}>
                <span className="grow">{none}</span>{!value ? <Check className="tick" /> : <span className="tick" />}
              </button>
            )}
            {groups.map((g) => {
              const list = shown.filter((m) => m.providerId === g);
              return (
                <div key={g}>
                  <div className="menu-head"><span>{list[0].provider}</span><small>{list[0].local ? "on this computer" : "over the internet"}</small></div>
                  {list.map((m) => (
                    <button type="button" key={m.id} role="option" aria-selected={m.id === value} className={`menu-item${m.id === value ? " on" : ""}`} onClick={() => choose(m.id)}>
                      <span className="grow">{m.name}{hint(m) && <small className="menu-hint"> {hint(m)}</small>}</span>
                      {m.running && <span className="state up menu-state">running</span>}
                      {m.id === value ? <Check className="tick" /> : <span className="tick" />}
                    </button>
                  ))}
                </div>
              );
            })}
            {!shown.length && <div className="menu-empty">{!models ? (failed ? `The models couldn't be listed: ${failed}` : "Looking for models…") : all.length ? "No model matches." : "No models found yet. Set one up under Local models or Online models."}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
