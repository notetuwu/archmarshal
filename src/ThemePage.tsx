// The look of the portal and of the apps inside it: presets to start from, then every colour, the font, the corners
// and the spacing. Changes show at once (the page itself is the preview) and are saved by themselves.
import { COLOR_LABELS, DEFAULT_THEME, FONTS, PRESETS, type FontKey, type Theme, type ThemeColors } from "../shared/theme";

export function ThemePage({ theme, onChange }: { theme: Theme; onChange: (t: Theme) => void }) {
  const set = (patch: Partial<Theme>) => onChange({ ...theme, preset: "", ...patch });
  const setColor = (k: keyof ThemeColors, v: string) => { if (/^#[0-9a-f]{6}$/i.test(v)) set({ colors: { ...theme.colors, [k]: v.toLowerCase() } }); };
  return (
    <>
      <p className="lead">How {theme.brand} looks. The colours, font and corners carry into the apps opened inside it.</p>

      <h2>Start from</h2>
      <div className="presets">
        {Object.entries(PRESETS).map(([id, p]) => {
          const c = p.theme.colors;
          return (
            <button key={id} className={`preset${theme.preset === id ? " on" : ""}`} onClick={() => onChange({ ...p.theme, preset: id, brand: theme.brand, tagline: theme.tagline })}>
              <div className="sw" style={{ background: c.bg }}>
                <i style={{ background: c.sidebar }} />
                <div><span style={{ background: c.accent, width: "55%" }} /><span style={{ background: c.ink, width: "85%", opacity: .8 }} /><span style={{ background: c.muted, width: "65%" }} /></div>
              </div>
              <b style={{ background: c.panel, color: c.ink, fontFamily: FONTS[p.theme.font].css }}>{p.name}</b>
            </button>
          );
        })}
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
        <button className="btn" onClick={() => onChange({ ...DEFAULT_THEME, brand: theme.brand, tagline: theme.tagline })}>Back to the default look</button>
      </div>
    </>
  );
}
