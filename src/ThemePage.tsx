// The look of the portal and of the apps inside it: presets to start from, then every colour, the font, the corners
// and the spacing. A look can also be made from a picture (its colours picked out and checked), and a picture can sit
// behind the portal's own surfaces. Changes show at once (the page itself is the preview) and are saved by themselves.
import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { COLOR_LABELS, DEFAULT_THEME, FONTS, PRESETS, type FontKey, type Theme, type ThemeColors, type WallPos, type Wallpaper } from "../shared/theme";
import { contrastReport, fileToDataUrl, fixColors, loadImage, pickFromImage } from "./palette";
import { post } from "./api";

interface Pick { file: File; thumb: string; colors: ThemeColors; scheme: "dark" | "light" }

export function ThemePage({ theme, onChange }: { theme: Theme; onChange: (t: Theme) => void }) {
  const set = (patch: Partial<Theme>) => onChange({ ...theme, preset: "", ...patch });
  const setColor = (k: keyof ThemeColors, v: string) => { if (/^#[0-9a-f]{6}$/i.test(v)) set({ colors: { ...theme.colors, [k]: v.toLowerCase() } }); };
  const setWall = (patch: Partial<Wallpaper>) => onChange({ ...theme, wallpaper: { ...theme.wallpaper, ...patch } });
  const [pick, setPick] = useState<Pick | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const noteTimer = useRef(0);
  const complain = (e: unknown) => { setNote((e as Error).message); clearTimeout(noteTimer.current); noteTimer.current = window.setTimeout(() => setNote(""), 9000); };

  /** Read a picked file: shrunk for the palette, and kept as it is for the server (the background). */
  const onPickFile = async (file: File | undefined) => {
    if (!file) return;
    setNote("");
    try {
      if (!file.type.startsWith("image/")) throw new Error("That isn't a picture.");
      const url = URL.createObjectURL(file);
      try { const { colors, scheme, thumb } = pickFromImage(await loadImage(url)); setPick({ file, colors, scheme, thumb }); } finally { URL.revokeObjectURL(url); }
    } catch (e) { complain(e); setPick(null); }
  };
  /** Put the picture's colours on the theme — and, asked for, keep the picture itself as the background. */
  const usePick = async (asWall: boolean) => {
    if (!pick || busy) return;
    setBusy(true); setNote("");
    try {
      let wallpaper = theme.wallpaper;
      if (asWall) {
        if (pick.file.size > 18e6) throw new Error("That picture is over 18 MB; pick a smaller one for the background.");
        const { url } = await post<{ url: string }>("/api/wallpaper", { which: pick.scheme, data: await fileToDataUrl(pick.file) });
        wallpaper = { ...wallpaper, [pick.scheme]: `${url}?v=${Date.now()}` };
      }
      onChange({ ...theme, preset: "", scheme: pick.scheme, colors: pick.colors, wallpaper });
    } catch (e) { complain(e); } finally { setBusy(false); }
  };
  const uploadWall = async (which: "dark" | "light", file: File | undefined) => {
    if (!file || busy) return;
    setBusy(true); setNote("");
    try {
      if (!file.type.startsWith("image/")) throw new Error("That isn't a picture.");
      if (file.size > 18e6) throw new Error("That picture is over 18 MB; pick a smaller one.");
      const { url } = await post<{ url: string }>("/api/wallpaper", { which, data: await fileToDataUrl(file) });
      setWall({ [which]: `${url}?v=${Date.now()}` });
    } catch (e) { complain(e); } finally { setBusy(false); }
  };

  const report = contrastReport(theme.colors);
  const failing = report.filter((r) => !r.ok);
  const wp = theme.wallpaper;

  return (
    <>
      <p className="lead">How {theme.brand} looks. The colours, font and corners carry into the apps opened inside it.</p>

      <h2>Start from</h2>
      <div className="presets">
        {Object.entries(PRESETS).map(([id, p]) => {
          const c = p.theme.colors;
          return (
            <button key={id} className={`preset${theme.preset === id ? " on" : ""}`} onClick={() => onChange({ ...p.theme, wallpaper: theme.wallpaper, preset: id, brand: theme.brand, tagline: theme.tagline })}>
              <div className="sw" style={{ background: c.bg }}>
                <i style={{ background: c.sidebar }} />
                <div><span style={{ background: c.accent, width: "55%" }} /><span style={{ background: c.ink, width: "85%", opacity: .8 }} /><span style={{ background: c.muted, width: "65%" }} /></div>
              </div>
              <b style={{ background: c.panel, color: c.ink, fontFamily: FONTS[p.theme.font].css }}>{p.name}</b>
            </button>
          );
        })}
      </div>

      <h2>From a picture</h2>
      <div className="box">
        <div className="row">
          <label className="btn"><Upload /> Pick a picture…<input type="file" accept="image/*" hidden onChange={(e) => { void onPickFile(e.target.files?.[0]); e.target.value = ""; }} /></label>
          <span className="muted">Its colours are picked out for the accent, the background and the text, and checked so they stay readable.</span>
        </div>
        {note && <span style={{ color: "var(--warn)", fontSize: ".9em" }}>{note}</span>}
        {pick && (
          <div className="row" style={{ alignItems: "start", gap: 14 }}>
            <img src={pick.thumb} alt="The picture, shrunk" style={{ width: 110, height: "auto", borderRadius: "var(--radius)", border: "1px solid var(--line)", flex: "none" }} />
            <div style={{ display: "grid", gap: 8, justifyItems: "start" }}>
              <div className="row" style={{ gap: 4 }}>
                {(Object.keys(pick.colors) as (keyof ThemeColors)[]).map((k) => (
                  <span key={k} title={COLOR_LABELS[k]} style={{ width: 20, height: 20, borderRadius: 6, background: pick.colors[k], border: "1px solid var(--line-strong)" }} />
                ))}
              </div>
              <span className="muted">A {pick.scheme} look from the picture's own tones.</span>
              <div className="row">
                <button className="btn primary" disabled={busy} onClick={() => void usePick(false)}>{busy ? "Working…" : "Use these colours"}</button>
                <button className="btn" disabled={busy} onClick={() => void usePick(true)}>Use them, and set it as the background</button>
              </div>
            </div>
          </div>
        )}
      </div>

      <h2>Name</h2>
      <div className="box"><div className="grid2">
        <label className="field">What it's called<input value={theme.brand} maxLength={30} onChange={(e) => set({ brand: e.target.value, preset: theme.preset })} /></label>
        <label className="field">The line under it<input value={theme.tagline} maxLength={80} onChange={(e) => set({ tagline: e.target.value, preset: theme.preset })} /></label>
      </div></div>

      <h2>Colours</h2>
      <div className="box">
        <div className="row">
          <span className="muted">Kind</span>
          <div className="seg">
            <button className={theme.scheme === "dark" ? "on" : ""} onClick={() => set({ scheme: "dark" })}>Dark</button>
            <button className={theme.scheme === "light" ? "on" : ""} onClick={() => set({ scheme: "light" })}>Light</button>
          </div>
          <span className="muted" style={{ fontSize: ".86em" }}>Tells maps, scrollbars and the apps which way to lean; the colours below are yours either way.</span>
        </div>
        <div className="colors">
          {(Object.keys(COLOR_LABELS) as (keyof ThemeColors)[]).map((k) => (
            <div className="color" key={k}>
              <input type="color" value={theme.colors[k]} onChange={(e) => setColor(k, e.target.value)} aria-label={COLOR_LABELS[k]} />
              <label>{COLOR_LABELS[k]}<input type="text" key={theme.colors[k]} defaultValue={theme.colors[k]} maxLength={7} spellCheck={false} onBlur={(e) => setColor(k, e.target.value.trim())} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>
            </div>
          ))}
        </div>
      </div>

      <h2>Readability</h2>
      <div className="box">
        {report.map((r) => (
          <div className="row" key={r.label}>
            <span className="grow">{r.label}</span>
            <span className="muted" style={{ fontVariantNumeric: "tabular-nums", fontSize: ".88em" }}>{r.ratio.toFixed(1)} : 1</span>
            <span className={`chip ${r.ok ? "ok" : "warn"}`}>{r.ok ? "Good" : `Wants ${r.need}:1`}</span>
          </div>
        ))}
        {failing.length > 0 && (
          <div className="row">
            <button className="btn small" onClick={() => set({ colors: fixColors(theme.colors, theme.scheme) })}>Fix the {failing.length === 1 ? "one that fails" : `${failing.length} that fail`}</button>
            <span className="muted" style={{ fontSize: ".88em" }}>Nudges the text colours until they pass, keeping their hue as far as it can.</span>
          </div>
        )}
      </div>

      <h2>Type and shape</h2>
      <div className="box">
        <div className="grid2">
          <label className="field">Font
            <select value={theme.font} onChange={(e) => set({ font: e.target.value as FontKey })}>
              {(Object.keys(FONTS) as FontKey[]).map((f) => <option key={f} value={f}>{FONTS[f].name}</option>)}
            </select>
          </label>
          <label className="field">Text size
            <div className="range"><input type="range" min={12} max={18} step={1} value={theme.fontSize} onChange={(e) => set({ fontSize: Number(e.target.value) })} /><output>{theme.fontSize} px</output></div>
          </label>
          <label className="field">Corners
            <div className="range"><input type="range" min={0} max={20} step={1} value={theme.radius} onChange={(e) => set({ radius: Number(e.target.value) })} /><output>{theme.radius} px</output></div>
          </label>
          <div className="field">Spacing
            <div className="seg" style={{ justifySelf: "start" }}>
              {(["compact", "cozy", "roomy"] as const).map((d) => <button key={d} className={theme.density === d ? "on" : ""} onClick={() => set({ density: d })}>{d[0].toUpperCase() + d.slice(1)}</button>)}
            </div>
          </div>
        </div>
      </div>

      <h2>Background</h2>
      <div className="box">
        <div className="grid2">
          {(["dark", "light"] as const).map((kind) => (
            <div className="field" key={kind}>
              The {kind} picture
              <div className="row" style={{ gap: 8 }}>
                {wp[kind] ? (
                  <>
                    <img src={wp[kind]} alt={`The ${kind} picture`} style={{ width: 84, height: 52, objectFit: "cover", borderRadius: "var(--radius)", border: "1px solid var(--line)" }} />
                    <button className="btn small" disabled={busy} onClick={() => setWall({ [kind]: "" })}>Remove</button>
                  </>
                ) : (
                  <label className="btn small"><Upload /> Pick…<input type="file" accept="image/*" hidden onChange={(e) => { void uploadWall(kind, e.target.files?.[0]); e.target.value = ""; }} /></label>
                )}
              </div>
            </div>
          ))}
        </div>
        {(wp.dark || wp.light) && (
          <div className="grid2">
            <label className="field">How much shows
              <div className="range"><input type="range" min={0} max={100} step={1} value={wp.strength} onChange={(e) => setWall({ strength: Number(e.target.value) })} /><output>{wp.strength}%</output></div>
            </label>
            <label className="field">Blur
              <div className="range"><input type="range" min={0} max={24} step={1} value={wp.blur} onChange={(e) => setWall({ blur: Number(e.target.value) })} /><output>{wp.blur} px</output></div>
            </label>
            <div className="field">Fit
              <div className="seg" style={{ justifySelf: "start" }}>
                {(["cover", "contain", "tile"] as const).map((f) => <button key={f} className={wp.fit === f ? "on" : ""} onClick={() => setWall({ fit: f })}>{f[0].toUpperCase() + f.slice(1)}</button>)}
              </div>
            </div>
            <label className="field">Where it sits
              <select value={wp.pos} onChange={(e) => setWall({ pos: e.target.value as WallPos })}>
                {(["center", "top", "bottom", "left", "right", "top left", "top right", "bottom left", "bottom right"] as WallPos[]).map((pos) => <option key={pos} value={pos}>{pos}</option>)}
              </select>
            </label>
          </div>
        )}
        <span className="muted" style={{ fontSize: ".88em" }}>Behind the portal only: the sidebar, the pages and the terminal see through to it. An app opened inside keeps its own look, and the pictures are kept on this computer.</span>
      </div>

      <h2>How it comes out</h2>
      <div className="box">
        <div className="rc-msg me" style={{ justifySelf: "end" }}>Plan a week in the Alps, lakes and old towns.</div>
        <div className="md"><p>Here's a route with <strong>four stays</strong> and no drive over three hours. <a href="#" onClick={(e) => e.preventDefault()}>A link</a> looks like this.</p></div>
        <div className="row">
          <button className="btn primary">Accept</button><button className="btn">Another button</button>
          <span className="chip ok">Good</span><span className="chip warn">Warning</span><span className="chip">Quiet</span>
        </div>
        <input placeholder="A field to type in" />
      </div>

      <div className="row" style={{ marginTop: 18 }}>
        <button className="btn" onClick={() => onChange({ ...DEFAULT_THEME, brand: theme.brand, tagline: theme.tagline, wallpaper: theme.wallpaper })}>Back to the default look</button>
      </div>
    </>
  );
}