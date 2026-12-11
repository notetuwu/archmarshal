// Settings → Voice input: which model turns speech into text (server/voice.ts). Nothing of it comes with the app: each
// model is a download here, and the first one also brings the engine both run on. The one picked is used; removing the
// last one removes the engine too.
import { useEffect, useState } from "react";
import { Download, LoaderCircle, Trash2, TriangleAlert, X } from "lucide-react";

type Model = "whisper" | "parakeet";
interface Engines {
  engine: Model | null; chosen: Model; available: boolean;
  voiceEngine: { installed: boolean; size: number; bundled: boolean };
  whisper: { installed: boolean; size: number }; parakeet: { installed: boolean; size: number };
  download?: { model: Model; stage: "engine" | "model"; received: number; total: number; error?: string };
}
const mb = (n: number) => `${Math.round(n / 1e6)} MB`;
const call = async (method: string, path: string, body?: unknown): Promise<Engines> => {
  const r = await fetch(`/api/voice${path}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
};

const MODELS: { id: Model; name: string; about: string }[] = [
  { id: "whisper", name: "Whisper (base)", about: "OpenAI's Whisper, the small one: quick, but often gets words and names wrong." },
  { id: "parakeet", name: "Parakeet", about: "NVIDIA's Parakeet TDT 0.6B: far fewer mistakes, with punctuation, and faster still. English, German and 23 more languages." },
];

export function VoiceSettings({ brand }: { brand: string }) {
  const [e, setE] = useState<Engines | null>(null);
  const [error, setError] = useState("");
  const d = e?.download, fetching = !!d && !d.error;

  useEffect(() => { call("GET", "").then(setE, (x) => setError((x as Error).message)); }, []);
  // While it downloads, the bar follows along.
  useEffect(() => {
    if (!fetching) return;
    const t = setInterval(() => call("GET", "").then(setE, () => {}), 700);
    return () => clearInterval(t);
  }, [fetching]);
  const act = (p: Promise<Engines>) => { setError(""); p.then(setE, (x) => setError((x as Error).message)); };
  // (The engine comes along with the first model, once: said beside each download while it isn't here.)
  const engineToo = e && !e.voiceEngine.installed && e.voiceEngine.size ? ` + ${mb(e.voiceEngine.size)} for the voice engine` : "";

  return <>
    <p className="lead">What you say into the microphone is turned into text on this computer; the sound never leaves it. Voice input is a download, so {brand} stays small without it: pick a model.</p>
    <div className="box">
      {MODELS.map((m) => {
        const info = e?.[m.id], mine = d?.model === m.id;
        return (
          <div className="voice-model" key={m.id}>
            <label className="check"><input type="radio" name="voice-engine" disabled={!info?.installed} checked={!!info?.installed && e?.engine === m.id} onChange={() => act(call("PUT", "/engine", { engine: m.id }))} />
              <span><b>{m.name}</b><br /><span className="muted small">{m.about} {info?.installed ? "Downloaded" : "A download of"} {mb(info?.size || 0)}{info?.installed ? "." : `${engineToo}.`}</span></span></label>
            {e && !info?.installed && !(fetching && mine) && <div className="row">
              <button className="btn small" disabled={fetching} onClick={() => act(call("POST", `/${m.id}`))}><Download /> {mine && d?.error ? "Try again" : `Download ${m.name.split(" ")[0]}`}</button>
              {m.id === "whisper" && !engineToo && !e.whisper.installed && <span className="muted small">From huggingface.co, into this app's data folder.</span>}
            </div>}
            {fetching && mine && d && <div className="row">
              <div className="bar grow"><span><LoaderCircle className="spin" /> {d.stage === "engine" ? "The voice engine…" : `${m.name.split(" ")[0]}…`}</span><i><em style={{ width: `${d.total ? (d.received / d.total) * 100 : 0}%` }} /></i><b>{mb(d.received)}{d.total ? ` of ${mb(d.total)}` : ""}</b></div>
              <button className="icon-btn" title="Stop the download (what's whole of it is kept for next time)" onClick={() => act(call("DELETE", `/${m.id}`))}><X /></button>
            </div>}
            {mine && d?.error && <span className="msg-error"><TriangleAlert /> {d.error}</span>}
            {info?.installed && <div className="row">
              <span className="muted small">{e?.engine === m.id ? "In use." : "Downloaded."}{info.installed && !e?.voiceEngine.installed ? " The voice engine isn't here for this version: download it again to use it." : ""}</span>
              {!e?.voiceEngine.installed && <button className="btn small" disabled={fetching} onClick={() => act(call("POST", `/${m.id}`))}><Download /> Get the voice engine ({mb(e?.voiceEngine.size || 0)})</button>}
              <button className="icon-btn" title={`Remove ${m.name.split(" ")[0]}'s files${(e?.whisper.installed && e?.parakeet.installed) ? "" : " (the voice engine goes too: nothing of voice input stays)"}`} onClick={() => act(call("DELETE", `/${m.id}`))}><Trash2 /></button>
            </div>}
          </div>
        );
      })}
      {error && <span className="msg-error"><TriangleAlert /> {error}</span>}
    </div>
  </>;
}
