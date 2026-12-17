// The look of the portal and of the apps inside it: presets to start from, then every colour, the font, the corners
// and the spacing. A look can also be made from a picture (its colours picked out and checked), and a picture can sit
// behind the portal's own surfaces. Changes show at once (the page itself is the preview) and are saved by themselves.
import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import {
  COLOR_LABELS,
  DEFAULT_THEME,
  FONTS,
  PRESETS,
  type FontKey,
  type Theme,
  type ThemeColors,
  type WallPos,
  type Wallpaper,
} from "../shared/theme";
import { contrastReport, fileToDataUrl, fixColors, loadImage, pickFromImage } from "./palette";
import { Trans, useTranslation } from "react-i18next";
import { post } from "./api";
import { formatNumber } from "./i18n/format";

/** Keys of what the person reads for the theme's parts (their English names in shared/theme.ts and src/palette.ts are
 *  the fallback for any not listed). */
const COLOR_KEYS: Record<keyof ThemeColors, string> = {
  bg: "theme.color.bg",
  sidebar: "theme.color.sidebar",
  panel: "theme.color.panel",
  field: "theme.color.field",
  ink: "theme.color.ink",
  muted: "theme.color.muted",
  line: "theme.color.line",
  accent: "theme.color.accent",
  accentInk: "theme.color.accentInk",
  ok: "theme.color.ok",
  warn: "theme.color.warn",
};
const CHECK_KEYS: Record<string, string> = {
  "ink/bg": "theme.check.inkBg",
  "ink/panel": "theme.check.inkPanel",
  "muted/bg": "theme.check.mutedBg",
  "accent/bg": "theme.check.accentBg",
  "accentInk/accent": "theme.check.accentInk",
};
const PRESET_KEYS: Record<string, string> = {
  "planner-dark": "theme.preset.plannerDark",
  "planner-light": "theme.preset.plannerLight",
  voyage: "theme.preset.voyage",
  fjord: "theme.preset.fjord",
  terminal: "theme.preset.terminal",
  paper: "theme.preset.paper",
  dusk: "theme.preset.dusk",
};
const FONT_KEYS: Record<string, string> = {
  inter: "theme.font.inter",
  system: "theme.font.system",
  mono: "theme.font.mono",
  serif: "theme.font.serif",
  rounded: "theme.font.rounded",
};
const DENSITY_KEYS = {
  compact: "theme.density.compact",
  cozy: "theme.density.cozy",
  roomy: "theme.density.roomy",
} as const;
const FIT_KEYS = { cover: "theme.fit.cover", contain: "theme.fit.contain", tile: "theme.fit.tile" } as const;
const POS_KEYS: Record<WallPos, string> = {
  center: "theme.pos.center",
  top: "theme.pos.top",
  bottom: "theme.pos.bottom",
  left: "theme.pos.left",
  right: "theme.pos.right",
  "top left": "theme.pos.topLeft",
  "top right": "theme.pos.topRight",
  "bottom left": "theme.pos.bottomLeft",
  "bottom right": "theme.pos.bottomRight",
};

interface Pick {
  file: File;
  thumb: string;
  colors: ThemeColors;
  scheme: "dark" | "light";
}

export function ThemePage({ theme, onChange }: { theme: Theme; onChange: (t: Theme) => void }) {
  const { t } = useTranslation("settings");
  /** A name from a table of keys, else the English it came with. */
  const named = (table: Record<string, string>, id: string, fallback: string) => (table[id] ? t(table[id]) : fallback);
  const set = (patch: Partial<Theme>) => onChange({ ...theme, preset: "", ...patch });
  const setColor = (k: keyof ThemeColors, v: string) => {
    if (/^#[0-9a-f]{6}$/i.test(v)) set({ colors: { ...theme.colors, [k]: v.toLowerCase() } });
  };
  const setWall = (patch: Partial<Wallpaper>) => onChange({ ...theme, wallpaper: { ...theme.wallpaper, ...patch } });
  const [pick, setPick] = useState<Pick | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const noteTimer = useRef(0);
  const complain = (e: unknown) => {
    setNote((e as Error).message);
    clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setNote(""), 9000);
  };

  /** Read a picked file: shrunk for the palette, and kept as it is for the server (the background). */
  const onPickFile = async (file: File | undefined) => {
    if (!file) return;
    setNote("");
    try {
      if (!file.type.startsWith("image/")) throw new Error(t("theme.notPicture"));
      const url = URL.createObjectURL(file);
      try {
        const { colors, scheme, thumb } = pickFromImage(await loadImage(url));
        setPick({ file, colors, scheme, thumb });
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (e) {
      complain(e);
      setPick(null);
    }
  };
  /** Put the picture's colours on the theme — and, asked for, keep the picture itself as the background. */
  const usePick = async (asWall: boolean) => {
    if (!pick || busy) return;
    setBusy(true);
    setNote("");
    try {
      let wallpaper = theme.wallpaper;
      if (asWall) {
        if (pick.file.size > 18e6) throw new Error(t("theme.tooBig"));
        const { url } = await post<{ url: string }>("/api/wallpaper", {
          which: pick.scheme,
          data: await fileToDataUrl(pick.file),
        });
        wallpaper = { ...wallpaper, [pick.scheme]: `${url}?v=${Date.now()}` };
      }
      onChange({ ...theme, preset: "", scheme: pick.scheme, colors: pick.colors, wallpaper });
    } catch (e) {
      complain(e);
    } finally {
      setBusy(false);
    }
  };
  const uploadWall = async (which: "dark" | "light", file: File | undefined) => {
    if (!file || busy) return;
    setBusy(true);
    setNote("");
    try {
      if (!file.type.startsWith("image/")) throw new Error(t("theme.notPicture"));
      if (file.size > 18e6) throw new Error(t("theme.tooBig"));
      const { url } = await post<{ url: string }>("/api/wallpaper", { which, data: await fileToDataUrl(file) });
      setWall({ [which]: `${url}?v=${Date.now()}` });
    } catch (e) {
      complain(e);
    } finally {
      setBusy(false);
    }
  };

  const report = contrastReport(theme.colors);
  const failing = report.filter((r) => !r.ok);
  const wp = theme.wallpaper;

  return (
    <>
      <p className="lead">{t("theme.lead", { brand: theme.brand })}</p>

      <h2>{t("theme.presets")}</h2>
      <div className="presets">
        {Object.entries(PRESETS).map(([id, p]) => {
          const c = p.theme.colors;
          return (
            <button
              key={id}
              className={`preset${theme.preset === id ? " on" : ""}`}
              onClick={() =>
                onChange({
                  ...p.theme,
                  wallpaper: theme.wallpaper,
                  preset: id,
                  brand: theme.brand,
                  tagline: theme.tagline,
                })
              }
            >
              <div className="sw" style={{ background: c.bg }}>
                <i style={{ background: c.sidebar }} />
                <div>
                  <span style={{ background: c.accent, width: "55%" }} />
                  <span style={{ background: c.ink, width: "85%", opacity: 0.8 }} />
                  <span style={{ background: c.muted, width: "65%" }} />
                </div>
              </div>
              <b style={{ background: c.panel, color: c.ink, fontFamily: FONTS[p.theme.font].css }}>
                {named(PRESET_KEYS, id, p.name)}
              </b>
            </button>
          );
        })}
      </div>

      <h2>{t("theme.fromPicture")}</h2>
      <div className="box">
        <div className="row">
          <label className="btn">
            <Upload /> {t("theme.choosePicture")}
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                void onPickFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          <span className="muted">{t("theme.fromPictureHint")}</span>
        </div>
        {note && <span style={{ color: "var(--warn)", fontSize: ".9em" }}>{note}</span>}
        {pick && (
          <div className="row" style={{ alignItems: "start", gap: 14 }}>
            <img
              src={pick.thumb}
              alt={t("theme.chosenAlt")}
              style={{
                width: 110,
                height: "auto",
                borderRadius: "var(--radius)",
                border: "1px solid var(--line)",
                flex: "none",
              }}
            />
            <div style={{ display: "grid", gap: 8, justifyItems: "start" }}>
              <div className="row" style={{ gap: 4 }}>
                {(Object.keys(pick.colors) as (keyof ThemeColors)[]).map((k) => (
                  <span
                    key={k}
                    title={named(COLOR_KEYS, k, COLOR_LABELS[k])}
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 6,
                      background: pick.colors[k],
                      border: "1px solid var(--line-strong)",
                    }}
                  />
                ))}
              </div>
              <span className="muted">{pick.scheme === "dark" ? t("theme.pickDark") : t("theme.pickLight")}</span>
              <div className="row">
                <button className="btn primary" disabled={busy} onClick={() => void usePick(false)}>
                  {busy ? t("theme.applying") : t("theme.useColours")}
                </button>
                <button className="btn" disabled={busy} onClick={() => void usePick(true)}>
                  {t("theme.useBoth")}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <h2>{t("theme.name")}</h2>
      <div className="box">
        <div className="grid2">
          <label className="field">
            {t("theme.appName")}
            <input
              value={theme.brand}
              maxLength={30}
              onChange={(e) => set({ brand: e.target.value, preset: theme.preset })}
            />
          </label>
          <label className="field">
            {t("theme.tagline")}
            <input
              value={theme.tagline}
              maxLength={80}
              onChange={(e) => set({ tagline: e.target.value, preset: theme.preset })}
            />
          </label>
        </div>
      </div>

      <h2>{t("theme.colours")}</h2>
      <div className="box">
        <div className="row">
          <span className="muted">{t("theme.mode")}</span>
          <div className="seg">
            <button className={theme.scheme === "dark" ? "on" : ""} onClick={() => set({ scheme: "dark" })}>
              {t("theme.dark")}
            </button>
            <button className={theme.scheme === "light" ? "on" : ""} onClick={() => set({ scheme: "light" })}>
              {t("theme.light")}
            </button>
          </div>
          <span className="muted" style={{ fontSize: ".86em" }}>
            {t("theme.modeHint")}
          </span>
        </div>
        <div className="colors">
          {(Object.keys(COLOR_LABELS) as (keyof ThemeColors)[]).map((k) => (
            <div className="color" key={k}>
              <input
                type="color"
                value={theme.colors[k]}
                onChange={(e) => setColor(k, e.target.value)}
                aria-label={named(COLOR_KEYS, k, COLOR_LABELS[k])}
              />
              <label>
                {named(COLOR_KEYS, k, COLOR_LABELS[k])}
                <input
                  type="text"
                  key={theme.colors[k]}
                  defaultValue={theme.colors[k]}
                  maxLength={7}
                  spellCheck={false}
                  onBlur={(e) => setColor(k, e.target.value.trim())}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                />
              </label>
            </div>
          ))}
        </div>
      </div>

      <h2>{t("theme.readability")}</h2>
      <div className="box">
        {report.map((r) => (
          <div className="row" key={r.label}>
            <span className="grow">{named(CHECK_KEYS, `${r.a}/${r.b}`, r.label)}</span>
            <span className="muted" style={{ fontVariantNumeric: "tabular-nums", fontSize: ".88em" }}>
              {t("theme.ratio", {
                ratio: formatNumber(r.ratio, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
              })}
            </span>
            <span className={`chip ${r.ok ? "ok" : "warn"}`}>
              {r.ok ? t("theme.good") : t("theme.needs", { need: formatNumber(r.need) })}
            </span>
          </div>
        ))}
        {failing.length > 0 && (
          <div className="row">
            <button className="btn small" onClick={() => set({ colors: fixColors(theme.colors, theme.scheme) })}>
              {t("theme.fix", { count: failing.length })}
            </button>
            <span className="muted" style={{ fontSize: ".88em" }}>
              {t("theme.fixHint")}
            </span>
          </div>
        )}
      </div>

      <h2>{t("theme.typeShape")}</h2>
      <div className="box">
        <div className="grid2">
          <label className="field">
            {t("theme.fontLabel")}
            <select value={theme.font} onChange={(e) => set({ font: e.target.value as FontKey })}>
              {(Object.keys(FONTS) as FontKey[]).map((f) => (
                <option key={f} value={f}>
                  {named(FONT_KEYS, f, FONTS[f].name)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {t("theme.textSize")}
            <div className="range">
              <input
                type="range"
                min={12}
                max={18}
                step={1}
                value={theme.fontSize}
                onChange={(e) => set({ fontSize: Number(e.target.value) })}
              />
              <output>{t("theme.px", { n: formatNumber(theme.fontSize) })}</output>
            </div>
          </label>
          <label className="field">
            {t("theme.corners")}
            <div className="range">
              <input
                type="range"
                min={0}
                max={20}
                step={1}
                value={theme.radius}
                onChange={(e) => set({ radius: Number(e.target.value) })}
              />
              <output>{t("theme.px", { n: formatNumber(theme.radius) })}</output>
            </div>
          </label>
          <div className="field">
            {t("theme.spacing")}
            <div className="seg" style={{ justifySelf: "start" }}>
              {(["compact", "cozy", "roomy"] as const).map((d) => (
                <button key={d} className={theme.density === d ? "on" : ""} onClick={() => set({ density: d })}>
                  {t(DENSITY_KEYS[d])}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <h2>{t("theme.background")}</h2>
      <div className="box">
        <div className="grid2">
          {(["dark", "light"] as const).map((kind) => (
            <div className="field" key={kind}>
              {kind === "dark" ? t("theme.darkPicture") : t("theme.lightPicture")}
              <div className="row" style={{ gap: 8 }}>
                {wp[kind] ? (
                  <>
                    <img
                      src={wp[kind]}
                      alt={kind === "dark" ? t("theme.darkPicture") : t("theme.lightPicture")}
                      style={{
                        width: 84,
                        height: 52,
                        objectFit: "cover",
                        borderRadius: "var(--radius)",
                        border: "1px solid var(--line)",
                      }}
                    />
                    <button className="btn small" disabled={busy} onClick={() => setWall({ [kind]: "" })}>
                      {t("common:actions.remove")}
                    </button>
                  </>
                ) : (
                  <label className="btn small">
                    <Upload /> {t("theme.choose")}
                    <input
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(e) => {
                        void uploadWall(kind, e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                )}
              </div>
            </div>
          ))}
        </div>
        {(wp.dark || wp.light) && (
          <div className="grid2">
            <label className="field">
              {t("theme.strength")}
              <div className="range">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={wp.strength}
                  onChange={(e) => setWall({ strength: Number(e.target.value) })}
                />
                <output>{formatNumber(wp.strength / 100, { style: "percent" })}</output>
              </div>
            </label>
            <label className="field">
              {t("theme.blur")}
              <div className="range">
                <input
                  type="range"
                  min={0}
                  max={24}
                  step={1}
                  value={wp.blur}
                  onChange={(e) => setWall({ blur: Number(e.target.value) })}
                />
                <output>{t("theme.px", { n: formatNumber(wp.blur) })}</output>
              </div>
            </label>
            <div className="field">
              {t("theme.fitLabel")}
              <div className="seg" style={{ justifySelf: "start" }}>
                {(["cover", "contain", "tile"] as const).map((f) => (
                  <button key={f} className={wp.fit === f ? "on" : ""} onClick={() => setWall({ fit: f })}>
                    {t(FIT_KEYS[f])}
                  </button>
                ))}
              </div>
            </div>
            <label className="field">
              {t("theme.position")}
              <select value={wp.pos} onChange={(e) => setWall({ pos: e.target.value as WallPos })}>
                {(
                  [
                    "center",
                    "top",
                    "bottom",
                    "left",
                    "right",
                    "top left",
                    "top right",
                    "bottom left",
                    "bottom right",
                  ] as WallPos[]
                ).map((pos) => (
                  <option key={pos} value={pos}>
                    {t(POS_KEYS[pos])}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <span className="muted" style={{ fontSize: ".88em" }}>
          {t("theme.backgroundHint", { brand: theme.brand })}
        </span>
      </div>

      <h2>{t("theme.preview")}</h2>
      <div className="box">
        <div className="rc-msg me" style={{ justifySelf: "end" }}>
          {t("theme.sample.ask")}
        </div>
        <div className="md">
          <p>
            <Trans
              t={t}
              i18nKey="theme.sample.answer"
              components={{ strong: <strong />, a: <a href="#" onClick={(e) => e.preventDefault()} /> }}
            />
          </p>
        </div>
        <div className="row">
          <button className="btn primary">{t("theme.sample.accept")}</button>
          <button className="btn">{t("theme.sample.other")}</button>
          <span className="chip ok">{t("theme.good")}</span>
          <span className="chip warn">{t("theme.sample.warning")}</span>
          <span className="chip">{t("theme.sample.quiet")}</span>
        </div>
        <input placeholder={t("theme.sample.field")} />
      </div>

      <div className="row" style={{ marginTop: 18 }}>
        <button
          className="btn"
          onClick={() =>
            onChange({ ...DEFAULT_THEME, brand: theme.brand, tagline: theme.tagline, wallpaper: theme.wallpaper })
          }
        >
          {t("theme.reset")}
        </button>
      </div>
    </>
  );
}
