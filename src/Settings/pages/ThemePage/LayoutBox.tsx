// The layout and the motion (Settings → Theme): which bar a project has and what it opens with, and how answers and the
// text cursor move. They're the person's, not the preset's: changing them leaves the preset chosen.
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Play } from "lucide-react";
import type { Layout, Theme } from "../../../../shared/theme";
import { formatNumber } from "../../../i18n/format";

function Seg<T extends string>({
  name,
  now,
  options,
  set,
}: {
  name: string;
  now: T;
  options: [T, string][];
  set: (v: T) => void;
}) {
  return (
    <div className="set-row">
      <span>{name}</span>
      <div className="seg" role="group" aria-label={name}>
        {options.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={now === id ? "on" : ""}
            aria-pressed={now === id}
            onClick={() => set(id)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

const Tick = ({ on, set, children }: { on: boolean; set: (on: boolean) => void; children: ReactNode }) => (
  <label className="check">
    <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /> {children}
  </label>
);

export function LayoutBox({ theme, onChange }: { theme: Theme; onChange: (t: Theme) => void }) {
  const { t } = useTranslation("settings");
  const l = theme.layout,
    [played, setPlayed] = useState(0);
  const set = (patch: Partial<Layout>) => onChange({ ...theme, layout: { ...l, ...patch } });
  const own = l.side === "project",
    picture = theme.scheme === "dark" ? theme.wallpaper.dark : theme.wallpaper.light;
  return (
    <>
      <h2>{t("theme.layout.title")}</h2>
      <div className="box">
        <Seg
          name={t("theme.layout.side")}
          now={l.side}
          options={[
            ["fixed", t("theme.layout.fixed")],
            ["project", t("theme.layout.project")],
          ]}
          set={(side) => set({ side })}
        />
        <span className="muted">{t(own ? "theme.layout.projectHint" : "theme.layout.fixedHint")}</span>
        <Seg
          name={t("theme.layout.chatSide")}
          now={l.chatSide}
          options={[
            ["left", t("theme.layout.left")],
            ["right", t("theme.layout.right")],
          ]}
          set={(chatSide) => set({ chatSide })}
        />
        {own && (
          <>
            <Seg
              name={t("theme.layout.opens")}
              now={l.opens}
              options={[
                ["chat", t("theme.layout.chat")],
                ["both", t("theme.layout.both")],
                ["code", t("theme.layout.code")],
                ["last", t("theme.layout.last")],
              ]}
              set={(opens) => set({ opens })}
            />
            <Seg
              name={t("theme.layout.tabs")}
              now={l.tabs}
              options={[
                ["all", t("theme.layout.tabsAll")],
                ["named", t("theme.layout.tabsNamed")],
              ]}
              set={(tabs) => set({ tabs })}
            />
            <Seg
              name={t("theme.layout.look")}
              now={l.look}
              options={[
                ["quiet", t("theme.layout.quiet")],
                ["colour", t("theme.layout.colour")],
              ]}
              set={(look) => set({ look })}
            />
            <Tick on={l.chatTabs} set={(chatTabs) => set({ chatTabs })}>
              {t("theme.layout.chatTabs")}
            </Tick>
            <label className="set-row">
              <span>
                {t("theme.layout.frost")}
                {!picture && <span className="muted"> {t("theme.layout.frostNone")}</span>}
              </span>
              <div className="range">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={l.frost}
                  disabled={!picture}
                  onChange={(e) => set({ frost: Number(e.target.value) })}
                />
                <output>
                  {l.frost ? formatNumber(l.frost / 100, { style: "percent" }) : t("theme.layout.frostOff")}
                </output>
              </div>
            </label>
          </>
        )}
        <Tick on={l.topBar} set={(topBar) => set({ topBar })}>
          {t("theme.layout.topBar")} <span className="muted">{t("theme.layout.topBarHint")}</span>
        </Tick>
      </div>
      <h2>{t("theme.motion.title")}</h2>
      <div className="box">
        <Seg
          name={t("theme.motion.words")}
          now={l.words}
          options={[
            ["fade", t("theme.motion.fade")],
            ["rise", t("theme.motion.rise")],
            ["plain", t("theme.motion.plain")],
          ]}
          set={(words) => {
            set({ words });
            setPlayed((n) => n + 1);
          }}
        />
        <div className="set-row">
          <span className="md muted" key={played}>
            {t("theme.motion.sample")
              .split(" ")
              .map((w, i) => (
                <span key={i}>
                  <span className={l.words === "plain" ? "" : "word"} style={{ animationDelay: `${i * 70}ms` }}>
                    {w}
                  </span>{" "}
                </span>
              ))}
          </span>
          <button type="button" className="btn small" onClick={() => setPlayed((n) => n + 1)}>
            <Play /> {t("theme.motion.play")}
          </button>
        </div>
        <Tick on={l.caret} set={(caret) => set({ caret })}>
          {t("theme.motion.caret")}
        </Tick>
        {matchMedia("(prefers-reduced-motion: reduce)").matches && (
          <span className="muted">{t("theme.motion.reduced")}</span>
        )}
      </div>
    </>
  );
}
