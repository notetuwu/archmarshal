// Settings → Map data (shared/maps.ts, server/maps/): the folder on a big drive, the pieces downloaded whole (street
// map, OpenStreetMap's data, search) as voice input's download rows, the height map that's kept as the map shows it
// with areas saved for offline, and how the downloads behave (speed limit, night hours, pause).
import { useCallback, useEffect, useState } from "react";
import { Download, FolderOpen, LoaderCircle, Pause, Play, Plus, RotateCw, Search, Trash2, TriangleAlert, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { MapArea, MapJob, MapPiece, MapsState } from "../shared/maps";
import { askConfirm } from "./Ask";
import { api, post, put } from "./api";
import { FolderPicker } from "./code/FolderPicker";
import { formatDate, formatNumber } from "./i18n/format";

const RATES = [0, 5, 25, 100];
const ZOOMS = [14, 15, 16, 17, 18];
/** Metres a pixel of Mapterhorn's 512-pixel tiles cover at the equator, per zoom. */
const metres = (z: number) => 40_075_016 / 2 ** z / 512;
const size = (n: number) => n >= 1e12 ? `${formatNumber(n / 1e12, { maximumFractionDigits: 2 })} TB` : n >= 1e9 ? `${formatNumber(n / 1e9, { maximumFractionDigits: n >= 1e11 ? 0 : 1 })} GB` : `${formatNumber(Math.max(0, n) / 1e6, { maximumFractionDigits: n < 1e7 ? 1 : 0 })} MB`;
const hour = (h: number) => formatDate(new Date(2000, 0, 1, h), { hour: "2-digit", minute: "2-digit" });

const PIECES: Record<MapPiece, { name: string; about: string }> = {
  tiles: { name: "maps.pieces.tiles", about: "maps.pieces.tilesAbout" },
  osm: { name: "maps.pieces.osm", about: "maps.pieces.osmAbout" },
  search: { name: "maps.pieces.search", about: "maps.pieces.searchAbout" },
};

interface Place { name: string; kind: string; bounds: [number, number, number, number]; tiles: number[] }

export function MapsSettings() {
  const { t } = useTranslation("settings");
  const [s, setS] = useState<MapsState | null>(null);
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const load = useCallback(() => api<MapsState>("/api/maps").then((x) => { setS(x); }, (e) => setError((e as Error).message)), []);
  useEffect(() => { void load(); }, [load]);
  // While something downloads, the bars follow along.
  const busy = !!s?.job;
  useEffect(() => { if (!busy) return; const i = setInterval(load, 1000); return () => clearInterval(i); }, [busy, load]);
  const act = (p: Promise<MapsState>) => { setError(""); p.then(setS, (e) => setError((e as Error).message)); };
  const change = (patch: object) => act(put<MapsState>("/api/maps", patch));

  if (!s) return error ? <span className="msg-error"><TriangleAlert /> {error}</span> : <p className="muted"><LoaderCircle className="spin" /></p>;
  const job = s.job;

  return <>
    <p className="lead">{t("maps.lead")}</p>
    <div className="box">
      <div className="set-row">
        <span>{t("maps.folder")}<br /><span className="muted small">{s.folder || t("maps.noFolder")}{s.folder && s.free !== null && s.disk !== null ? ` · ${t("maps.free", { free: size(s.free), disk: size(s.disk) })}` : ""}</span></span>
        <button className="btn small" onClick={() => setPicking(true)}><FolderOpen /> {s.folder ? t("maps.change") : t("maps.choose")}</button>
      </div>
      {error && <span className="msg-error"><TriangleAlert /> {error}</span>}
    </div>

    <h2>{t("maps.downloads")}</h2>
    <div className="box">
      {s.pieces.map((p) => {
        const mine = job?.piece === p.id ? job : null;
        return (
          <div className="voice-model" key={p.id}>
            <span><b>{t(PIECES[p.id].name)}</b><br /><span className="muted small">{t(PIECES[p.id].about)} {p.have ? t("maps.have", { size: size(p.have.bytes), version: p.have.version }) : t("maps.about", { size: size(p.about) })}</span></span>
            {mine ? <JobRow job={mine} stopTip={t("maps.stopTip")} onStop={() => act(api<MapsState>(`/api/maps/pieces/${p.id}`, { method: "DELETE" }))} />
              : p.queued ? <div className="row"><span className="muted small">{s.paused ? t("maps.pausedQueued") : t("maps.queued")}</span><button className="icon-btn" title={t("maps.dequeueTip")} onClick={() => act(api<MapsState>(`/api/maps/pieces/${p.id}`, { method: "DELETE" }))}><X /></button></div>
              : <div className="row">
                {!p.have && <button className="btn small" disabled={!s.folder} onClick={() => act(post<MapsState>(`/api/maps/pieces/${p.id}`, {}))}><Download /> {p.partial ? t("maps.goOn", { size: size(p.partial) }) : t("maps.download")}</button>}
                {p.have && <button className="btn small" title={t("maps.updateTip")} onClick={() => act(post<MapsState>(`/api/maps/pieces/${p.id}`, {}))}><RotateCw /> {t("maps.update")}</button>}
                {p.have && <button className="icon-btn" title={t("maps.deleteTip")} onClick={async () => { if (await askConfirm({ ask: t("maps.deleteAsk", { name: t(PIECES[p.id].name), size: size(p.have!.bytes) }), ok: t("common:actions.delete"), danger: true })) act(api<MapsState>(`/api/maps/pieces/${p.id}/files`, { method: "DELETE" })); }}><Trash2 /></button>}
              </div>}
          </div>
        );
      })}
      <span className="muted small">{t("maps.later")}</span>
    </div>

    <h2>{t("maps.terrain")}</h2>
    <div className="box">
      <span className="muted small">{t("maps.terrainAbout")} {t("maps.terrainKept", { count: s.terrain.tiles, size: size(s.terrain.bytes) })}</span>
      {s.terrain.areas.map((a) => <AreaRow key={a.id} area={a} job={job?.area === a.id ? job : null} paused={s.paused} onRemove={() => act(api<MapsState>(`/api/maps/areas/${a.id}`, { method: "DELETE" }))} />)}
      <SaveArea disabled={!s.folder} onSaved={act} />
    </div>

    <h2>{t("maps.how")}</h2>
    <div className="box">
      <div className="set-row">
        <span title={t("maps.speedTip")}>{t("maps.speed")}</span>
        <div className="seg">{RATES.map((n) => <button key={n} className={s.rate === n ? "on" : ""} onClick={() => change({ rate: n })}>{n ? `${formatNumber(n)} MB/s` : t("maps.noLimit")}</button>)}</div>
      </div>
      <div className="set-row">
        <label className="check"><input type="checkbox" checked={s.night.on} onChange={(e) => change({ night: { ...s.night, on: e.target.checked } })} /><span>{t("maps.night")}</span></label>
        {s.night.on && <span className="row">
          <select value={s.night.from} onChange={(e) => change({ night: { ...s.night, from: Number(e.target.value) } })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hour(h)}</option>)}</select>
          <span className="muted">–</span>
          <select value={s.night.to} onChange={(e) => change({ night: { ...s.night, to: Number(e.target.value) } })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hour(h)}</option>)}</select>
        </span>}
      </div>
      <div className="set-row">
        <span>{s.paused ? t("maps.pausedAll") : t("maps.running")}</span>
        <button className="btn small" onClick={() => change({ paused: !s.paused })}>{s.paused ? <><Play /> {t("maps.resume")}</> : <><Pause /> {t("maps.pause")}</>}</button>
      </div>
    </div>
    {picking && <FolderPicker start={s.folder} recent={[]} onPick={(f) => { setPicking(false); change({ folder: f }); }} onClose={() => setPicking(false)} />}
  </>;
}

/** A download under way: its bar, figures and stop; or why it waits; or what went wrong. */
function JobRow({ job, onStop, stopTip }: { job: MapJob; onStop: () => void; stopTip: string }) {
  const { t } = useTranslation("settings");
  const pct = job.total ? (job.done / job.total) * 100 : 0;
  const left = job.rate > 0 && job.total ? (job.total - job.done) / job.rate : 0;
  const label = job.phase === "looking" ? t("maps.looking") : job.phase === "checking" ? t("maps.checking") : job.phase === "unpacking" ? t("maps.unpacking")
    : job.phase === "waiting" ? t("maps.waitsNight", { at: hour(new Date(job.until || 0).getHours()) }) : job.phase === "error" ? t("maps.retry", { at: formatDate(job.until || Date.now(), { hour: "2-digit", minute: "2-digit" }) }) : t("maps.downloading");
  return <>
    <div className="row">
      <div className="bar grow maps-job"><span>{job.phase !== "waiting" && job.phase !== "error" && <LoaderCircle className="spin" />} {label}</span><i><em style={{ width: `${pct}%` }} /></i>
        <b>{job.total ? `${size(job.done)} / ${size(job.total)}` : ""}{job.rate > 0 ? ` · ${size(job.rate)}/s` : ""}{left > 0 ? ` · ${t("maps.left", { time: duration(left) })}` : ""}</b></div>
      <button className="icon-btn" title={stopTip} onClick={onStop}><X /></button>
    </div>
    {job.phase === "error" && <span className="msg-error"><TriangleAlert /> {job.note}</span>}
  </>;
}
const duration = (sec: number) => sec >= 86400 ? `${formatNumber(Math.floor(sec / 86400))} d ${formatNumber(Math.round((sec % 86400) / 3600))} h` : sec >= 3600 ? `${formatNumber(Math.floor(sec / 3600))} h ${formatNumber(Math.round((sec % 3600) / 60))} min` : `${formatNumber(Math.max(1, Math.round(sec / 60)))} min`;

function AreaRow({ area, job, paused, onRemove }: { area: MapArea; job: MapJob | null; paused: boolean; onRemove: () => void }) {
  const { t } = useTranslation("settings");
  return (
    <div className="voice-model">
      <span><b>{area.name}</b><br /><span className="muted small">{t("maps.areaDetail", { zoom: area.maxZoom, metres: formatNumber(metres(area.maxZoom), { maximumFractionDigits: 1 }) })} · {area.left ? t("maps.areaLeft", { count: area.left }) : t("maps.areaHave", { count: area.tiles, size: size(area.bytes) })}</span></span>
      {job ? <JobRow job={job} stopTip={t("maps.areaRemoveTip")} onStop={onRemove} /> : <div className="row">
        {area.left > 0 && <span className="muted small">{paused ? t("maps.pausedQueued") : t("maps.queued")}</span>}
        <button className="icon-btn" title={t("maps.areaRemoveTip")} onClick={onRemove}><X /></button>
      </div>}
    </div>
  );
}

/** Find a place by name (Nominatim), pick the detail, save its height map for offline. */
function SaveArea({ disabled, onSaved }: { disabled: boolean; onSaved: (p: Promise<MapsState>) => void }) {
  const { t } = useTranslation("settings");
  const [open, setOpen] = useState(false), [q, setQ] = useState(""), [places, setPlaces] = useState<Place[] | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [zoom, setZoom] = useState(16);
  const find = () => { if (!q.trim()) return; setBusy(true); setError(""); api<{ places: Place[] }>(`/api/maps/place?q=${encodeURIComponent(q.trim())}`).then((r) => setPlaces(r.places), (e) => setError((e as Error).message)).finally(() => setBusy(false)); };
  if (!open) return <div className="row"><button className="btn small" disabled={disabled} onClick={() => setOpen(true)}><Plus /> {t("maps.saveArea")}</button></div>;
  return (
    <div className="box inset">
      <form className="row" onSubmit={(e) => { e.preventDefault(); find(); }}>
        <input className="grow" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("maps.placePlaceholder")} />
        <button className="btn small" disabled={busy || !q.trim()}>{busy ? <LoaderCircle className="spin" /> : <Search />} {t("maps.find")}</button>
        <button type="button" className="icon-btn" title={t("common:actions.close")} onClick={() => { setOpen(false); setPlaces(null); }}><X /></button>
      </form>
      <div className="set-row">
        <span title={t("maps.detailTip")}>{t("maps.detail")}</span>
        <div className="seg">{ZOOMS.map((z) => <button key={z} className={zoom === z ? "on" : ""} title={t("maps.zoomTip", { zoom: z })} onClick={() => setZoom(z)}>{formatNumber(metres(z), { maximumFractionDigits: 1 })} m</button>)}</div>
      </div>
      {error && <span className="msg-error"><TriangleAlert /> {error}</span>}
      {places && !places.length && <span className="muted small">{t("maps.nothingFound")}</span>}
      {places?.map((p, i) => {
        const n = p.tiles[ZOOMS.indexOf(zoom)];
        return (
          <div className="set-row" key={i}>
            <span>{p.name}<br /><span className="muted small">{t("maps.placeTiles", { count: n })}</span></span>
            <button className="btn small" disabled={n > 5_000_000} title={n > 5_000_000 ? t("maps.tooBig") : undefined} onClick={() => { onSaved(post<MapsState>("/api/maps/areas", { name: p.name.split(",")[0], bounds: p.bounds, maxZoom: zoom })); setOpen(false); setPlaces(null); setQ(""); }}><Download /> {t("maps.save")}</button>
          </div>
        );
      })}
    </div>
  );
}
