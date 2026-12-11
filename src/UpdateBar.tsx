// The bar at the top when a new version is out, the trip planner's: Update now (or Download, where this copy can't
// change itself), what's new in it, and Later (this version's bar stays away). While it installs, the bar says how far
// it is, and the page reloads into the new version once that answers (src/updates.ts), whatever is open.
import { Download, ExternalLink, LoaderCircle, TriangleAlert } from "lucide-react";
import { dismiss, installUpdate, useUpdates } from "./updates";

const mb = (n: number) => `${(n / 1e6).toFixed(0)} MB`;

export function UpdateBar({ brand }: { brand: string }) {
  const { state, follow, error, dismissed } = useUpdates();
  const info = state?.info, st = state?.status;
  if (!state?.packaged) return null;
  const notes = info?.notesUrl && <a className="link-btn" href={info.notesUrl} target="_blank" rel="noreferrer">What's new <ExternalLink /></a>;

  if (follow === "busy" && st?.phase === "downloading") {
    return <div className="update-bar" role="status"><LoaderCircle className="spin" /><span>Downloading {brand} {info?.latest}… {mb(st.received)}{st.total ? ` of ${mb(st.total)}` : ""}</span>
      {st.total > 0 && <i className="update-track"><em style={{ width: `${Math.min(100, (st.received / st.total) * 100)}%` }} /></i>}</div>;
  }
  if (follow === "busy" || follow === "restarting") return <div className="update-bar" role="status"><LoaderCircle className="spin" /><span>Installing {brand} {info?.latest}… the app restarts in a moment.</span></div>;
  if (follow === "slow") return <div className="update-bar warn" role="alert"><TriangleAlert /><span>The update is taking long. Close this window and start {brand} again.</span></div>;
  if (st?.phase === "error") {
    return <div className="update-bar warn" role="alert"><TriangleAlert /><span>The update didn't go through: {st.error}</span>
      {info?.notesUrl && <a className="link-btn" href={info.notesUrl} target="_blank" rel="noreferrer">Download it instead <ExternalLink /></a>}</div>;
  }
  if (!info?.newer || dismissed === info.latest) return null;
  const auto = info.mode !== "manual";
  return (
    <div className="update-bar">
      <span>{brand} <b>{info.latest}</b> is available (you have {info.current}).</span>
      {auto
        ? <button type="button" className="btn primary small" onClick={() => void installUpdate()}><Download /> Update now</button>
        : <a className="btn primary small" href={info.notesUrl} target="_blank" rel="noreferrer"><Download /> Download</a>}
      {notes}
      <button type="button" className="link-btn" onClick={() => dismiss(info.latest)}>Later</button>
      {error && <span className="update-bar-err"><TriangleAlert /> {error}</span>}
    </div>
  );
}
