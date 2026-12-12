// Settings → Voice → Reading aloud: the speech model's download (server/speech.ts), the voice it reads with, how fast,
// and whether answers are read by themselves. Like voice input, nothing of it comes with the app; the first download
// also brings the voice engine when voice input hasn't brought it already.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, Download, LoaderCircle, Square, Trash2, TriangleAlert, Volume2, X } from "lucide-react";
import { onSpeaking, setSpeechState, speak, stopSpeaking, useSpeech, type SpeechState } from "./voice/speak";

const mb = (n: number) => `${Math.round(n / 1e6)} MB`;
const call = async (method: string, path: string, body?: unknown): Promise<SpeechState> => {
  const r = await fetch(`/api/voice${path}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
};
interface Voice { id: string; name: string; language: string; installed: boolean }
const RATES: [number, string, string][] = [
  [0.85, "Slower", "A little slower than its own pace"],
  [1, "Normal", "The voice's own pace"],
  [1.2, "Faster", "A fifth faster"],
  [1.4, "Fast", "Two fifths faster: for listening through long answers"],
];
/** What "Hear it" says: a sentence in English and one in German, which each voice speaks. */
const SAMPLE = "Hello! This is how I sound when I read an answer aloud. Hallo, so klinge ich auf Deutsch.";

export function SpeechSettings() {
  const s = useSpeech();
  const [error, setError] = useState("");
  const d = s?.download, fetching = !!d && !d.error;
  const [voices, setVoices] = useState<Voice[]>([]);
  useEffect(() => { fetch("/api/voice/voices").then((r) => r.json()).then(setVoices, () => {}); }, [s?.ready]);
  // While it downloads, the bar follows along.
  useEffect(() => {
    if (!fetching) return;
    const t = setInterval(() => call("GET", "/speech").then(setSpeechState, () => {}), 700);
    return () => clearInterval(t);
  }, [fetching]);
  const act = (p: Promise<SpeechState>) => { setError(""); p.then(setSpeechState, (x) => setError((x as Error).message)); };
  const change = (patch: Partial<Pick<SpeechState, "voice" | "rate" | "auto">>) => act(call("PUT", "/speech", patch));
  const engineToo = s && !s.voiceEngine.installed && s.voiceEngine.size ? ` + ${mb(s.voiceEngine.size)} for the voice engine` : "";

  return (
    <div className="box ai-set">
      <span className="muted small">Answers read aloud by a voice made on this computer, sentence by sentence as they come: Supertone's Supertonic 3, with ten voices that each speak English, German and 29 more languages. Code, tables and addresses are left out.</span>
      {s && !s.installed && !fetching && <div className="row">
        <button type="button" className="btn small" onClick={() => act(call("POST", "/supertonic"))}><Download /> {d?.error ? "Try again" : "Download the voices"}</button>
        <span className="muted small">A download of {mb(s.size)}{engineToo}, from huggingface.co into this app's data folder.</span>
      </div>}
      {fetching && d && <div className="row">
        <div className="bar grow"><span><LoaderCircle className="spin" /> {d.stage === "engine" ? "The voice engine…" : "The voices…"}</span><i><em style={{ width: `${d.total ? (d.received / d.total) * 100 : 0}%` }} /></i><b>{mb(d.received)}{d.total ? ` of ${mb(d.total)}` : ""}</b></div>
        <button type="button" className="icon-btn" title="Stop the download (what's whole of it is kept for next time)" onClick={() => act(call("DELETE", "/supertonic"))}><X /></button>
      </div>}
      {d?.error && <span className="msg-error"><TriangleAlert /> {d.error}</span>}
      {s?.installed && <>
        <div className="row">
          <span className="muted small">Downloaded ({mb(s.size)}).{!s.voiceEngine.installed ? " The voice engine isn't here for this version: download it again to use it." : ""}</span>
          <span className="fill" />
          {!s.voiceEngine.installed && <button type="button" className="btn small" disabled={fetching} onClick={() => act(call("POST", "/supertonic"))}><Download /> Get the voice engine ({mb(s.voiceEngine.size)})</button>}
          <button type="button" className="icon-btn" title="Remove the voices' files (the voice engine goes too when voice input doesn't use it)" onClick={() => { stopSpeaking(); act(call("DELETE", "/supertonic")); }}><Trash2 /></button>
        </div>
        <div className="ai-set-rows">
          <div className="ai-set-row">
            <span>Voice</span>
            <VoicePick voices={voices} value={s.voice} rate={s.rate} ready={s.ready} onChange={(voice) => change({ voice })} />
          </div>
          <div className="ai-set-row">
            <span>Speed</span>
            <div className="seg" role="group" aria-label="How fast it reads">
              {RATES.map(([r, n, about]) => <button type="button" key={r} className={s.rate === r ? "on" : ""} aria-pressed={s.rate === r} title={about} onClick={() => change({ rate: r })}>{n}</button>)}
            </div>
          </div>
        </div>
        <label className="check" title="While an answer is being written, each sentence is read as soon as it's whole. Read aloud under an answer reads it any time, on or off."><input type="checkbox" checked={s.auto} onChange={(e) => change({ auto: e.target.checked })} /> Read answers aloud by themselves</label>
      </>}
      {error && <span className="msg-error"><TriangleAlert /> {error}</span>}
    </div>
  );
}

/** The voice: a menu of the ten, each with "Hear it" (a few words in English and German). */
function VoicePick({ voices, value, rate, ready, onChange }: { voices: Voice[]; value: string; rate: number; ready: boolean; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [hearing, setHearing] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const picked = voices.find((v) => v.id === value);
  useEffect(() => onSpeaking((on) => { if (!on) setHearing(null); }), []);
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
    const menu = wrap.current.querySelector<HTMLElement>(".menu");
    if (!menu) return;
    const r = wrap.current.getBoundingClientRect(), box = (wrap.current.closest(".set-body") || document.documentElement).getBoundingClientRect();
    const above = r.top - box.top, below = box.bottom - r.bottom, upward = above > below;
    setUp(upward);
    menu.style.setProperty("--menu-room", `${Math.max((upward ? above : below) - 8, 120)}px`);
  }, [open]);
  const hear = (id: string) => {
    if (hearing === id) { stopSpeaking(); return; }
    setHearing(id);
    void speak(SAMPLE, { voice: id, rate, interrupt: true }).then(() => setHearing((h) => (h === id ? null : h)));
  };
  const choose = (id: string) => { onChange(id); setOpen(false); wrap.current?.querySelector("button")?.focus(); };
  const arrows = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [...(wrap.current?.querySelectorAll<HTMLElement>(".speech-voice-pick") || [])];
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + items.length) % items.length].focus();
  };
  return (
    <div className="menu-wrap ai-model-wrap" ref={wrap} onKeyDown={arrows}>
      <button type="button" className={`btn ai-model${open ? " open" : ""}`} onClick={() => setOpen((o) => !o)} title="The voice answers are read with. Each one speaks English and German." aria-haspopup="listbox" aria-expanded={open}>
        <span>{picked?.name || value}</span><ChevronDown />
      </button>
      {open && (
        <div className={`menu ${up ? "up" : "down"}`} role="listbox">
          <div className="menu-list">
            {(["F", "M"] as const).map((g) => (
              <div key={g}>
                <div className="menu-head"><span>{g === "F" ? "Female voices" : "Male voices"}</span></div>
                {voices.filter((v) => v.id[0] === g).map((v) => (
                  <div key={v.id} className={`menu-item speech-voice${v.id === value ? " on" : ""}`}>
                    <button type="button" role="option" aria-selected={v.id === value} className="speech-voice-pick" onClick={() => choose(v.id)}>
                      <span className="grow">{v.name}</span>{v.id === value ? <Check className="tick" /> : <span className="tick" />}
                    </button>
                    <button type="button" className="icon-btn" disabled={!ready} onClick={() => hear(v.id)}
                      title={hearing === v.id ? "Stop" : `Hear it: ${v.name} says a few words in English and in German`}>{hearing === v.id ? <Square /> : <Volume2 />}</button>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
