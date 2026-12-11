// Settings → Voice input: which engine turns speech into text (server/voice.ts). Whisper "base" comes along; Parakeet
// is a download of its own, here, and is used once it's there.
import { useEffect, useState } from "react";
import { Download, LoaderCircle, Trash2, TriangleAlert, X } from "lucide-react";

interface Engines {
  engine: "whisper" | "parakeet"; chosen: "whisper" | "parakeet";
  parakeet: { installed: boolean; size: number; download?: { received: number; total: number; error?: string } };
}
const mb = (n: number) => `${Math.round(n / 1e6)} MB`;
const call = async (method: string, path: string, body?: unknown): Promise<Engines> => {
  const r = await fetch(`/api/voice${path}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
};

export function VoiceSettings({ brand }: { brand: string }) {
  const [e, setE] = useState<Engines | null>(null);
  const [error, setError] = useState("");
  const d = e?.parakeet.download, fetching = !!d && !d.error;

  useEffect(() => { call("GET", "").then(setE, (x) => setError((x as Error).message)); }, []);
  // While it downloads, the bar follows along.
  useEffect(() => {
    if (!fetching) return;
    const t = setInterval(() => call("GET", "").then(setE, () => {}), 700);
    return () => clearInterval(t);
  }, [fetching]);
  const act = (p: Promise<Engines>) => { setError(""); p.then(setE, (x) => setError((x as Error).message)); };

  return <>
    <p className="lead">What you say into the microphone is turned into text on this computer; the sound never leaves it.</p>
    <div className="box">
      <label className="check"><input type="radio" name="voice-engine" checked={e?.engine === "whisper"} onChange={() => act(call("PUT", "/engine", { engine: "whisper" }))} />
        <span><b>Whisper (small)</b><br /><span className="muted small">Comes with {brand}. Quick, but often gets words and names wrong.</span></span></label>
      <label className="check"><input type="radio" name="voice-engine" disabled={!e?.parakeet.installed} checked={e?.engine === "parakeet"} onChange={() => act(call("PUT", "/engine", { engine: "parakeet" }))} />
        <span><b>Parakeet</b><br /><span className="muted small">NVIDIA's Parakeet TDT 0.6B: far fewer mistakes, with punctuation, and faster still. English, German and 23 more languages. A download of {mb(e?.parakeet.size || 670e6)}.</span></span></label>
      {e && !e.parakeet.installed && !fetching && <div className="row">
        <button className="btn small" onClick={() => act(call("POST", "/parakeet"))}><Download /> {d?.error ? "Try again" : "Download Parakeet"}</button>
        <span className="muted small">From huggingface.co, into this app's data folder. It's used once it's there.</span>
      </div>}
      {fetching && d && <div className="row">
        <div className="bar grow"><span><LoaderCircle className="spin" /> Downloading…</span><i><em style={{ width: `${(d.received / d.total) * 100}%` }} /></i><b>{mb(d.received)} of {mb(d.total)}</b></div>
        <button className="icon-btn" title="Stop the download (what's done of it is thrown away)" onClick={() => act(call("DELETE", "/parakeet"))}><X /></button>
      </div>}
      {d?.error && <span className="msg-error"><TriangleAlert /> {d.error}</span>}
      {e?.parakeet.installed && <div className="row">
        <span className="muted small">Parakeet is downloaded ({mb(e.parakeet.size)}).</span>
        <button className="icon-btn" title="Remove Parakeet's files (Whisper is used again)" onClick={() => act(call("DELETE", "/parakeet"))}><Trash2 /></button>
      </div>}
      {error && <span className="msg-error"><TriangleAlert /> {error}</span>}
    </div>
  </>;
}
