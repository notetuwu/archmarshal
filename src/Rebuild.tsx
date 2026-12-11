// The built copy's Rebuild button (server/live.ts): builds Archmarshal again from its folder as it is now (with what was
// changed there, by hand or by a chat) and starts the new version; this window reloads once it answers. Only shown in
// the built copy (`npm run live`); `npm run dev` rebuilds by itself.
import { useEffect, useRef, useState } from "react";
import { LoaderCircle, RotateCw, TriangleAlert } from "lucide-react";
import type { LiveView } from "../shared/live";
import { api, post } from "./api";

export function Rebuild() {
  const [v, setV] = useState<LiveView | null>(null);
  /** While waiting: since when (the rebuild asked for, and the server that was running then). */
  const [busy, setBusy] = useState<{ at: number; started: number } | null>(null);
  const [note, setNote] = useState("");
  const timer = useRef(0);

  useEffect(() => { api<LiveView>("/api/live").then(setV).catch(() => {}); }, []);

  useEffect(() => {
    if (!busy) return;
    const look = async () => {
      let now: LiveView | null = null;
      try { now = await api<LiveView>("/api/live"); } catch { /* stopped for the switch: wait */ }
      if (now?.rebuild && now.rebuild.at >= busy.at - 5000 && now.rebuild.state === "failed") {
        setBusy(null); setV(now);
        setNote(`The rebuild didn't work: ${now.rebuild.error || "no reason given"} (more in data/logs/live-rebuild.log)`);
        return;
      }
      // A new server answers: the new version (or, if it didn't start, the one before, which says why above).
      if (now && now.started > busy.started) {
        if (now.rebuild?.state === "failed") { setBusy(null); setV(now); setNote(`The rebuild didn't work: ${now.rebuild.error}`); return; }
        location.reload();
        return;
      }
      timer.current = window.setTimeout(look, 1500);
    };
    timer.current = window.setTimeout(look, 1500);
    return () => clearTimeout(timer.current);
  }, [busy]);

  if (!v?.live) return null;

  const go = async () => {
    setNote("");
    const now = await api<LiveView>("/api/live").catch(() => v);
    if (now.working && !confirm(`${now.working} chat${now.working === 1 ? " is" : "s are"} working. Rebuilding restarts Archmarshal, which cuts ${now.working === 1 ? "it" : "them"} off. Rebuild now?`)) return;
    try { await post("/api/live/rebuild", {}); setBusy({ at: Date.now(), started: now.started }); }
    catch (e) { setNote((e as Error).message); }
  };

  return (
    <>
      <button className="nav" onClick={go} disabled={!!busy}
        title={busy ? "Rebuilding: this window reloads when the new version is up" : `Build Archmarshal again from its folder as it is now (changes not committed included) and restart it${v.commit ? `; now: ${v.commit.slice(0, 7)}` : ""}`}>
        {busy ? <LoaderCircle className="spin" /> : <RotateCw />}<span className="grow">{busy ? "Rebuilding…" : "Rebuild"}</span>
      </button>
      {note && <button className="nav warn" role="alert" title={`${note}\n\n(Click to hide.)`} onClick={() => setNote("")}><TriangleAlert /><span className="grow">Rebuild failed: hover for why</span></button>}
    </>
  );
}
