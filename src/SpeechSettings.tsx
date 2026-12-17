// Settings → Voice → Reading aloud: the two voice engines, each a download (server/speech.ts, kokoro.ts), the voice
// that reads English and the one that reads German, how fast, and whether answers are read by themselves. Like voice
// input, nothing of it comes with the app; the first download also brings the voice engine when voice input hasn't
// brought it already.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, Download, LoaderCircle, Square, Trash2, TriangleAlert, Volume2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { onSpeaking, setSpeechState, speak, stopSpeaking, useSpeech, type SpeechState } from "./voice/speak";
import { formatNumber } from "./i18n/format";

const mb = (n: number) => formatNumber(Math.round(n / 1e6), { style: "unit", unit: "megabyte" });
const call = async (method: string, path: string, body?: unknown): Promise<SpeechState> => {
  const r = await fetch(`/api/voice${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
};
interface Voice {
  id: string;
  name: string;
  engine: "supertonic" | "kokoro";
  languages: string[];
  accent?: string;
  gender: string;
  installed: boolean;
}
type Engine = Voice["engine"];
const ENGINES: { id: Engine; name: string; about: string }[] = [
  { id: "kokoro", name: "Kokoro", about: "speechSettings.kokoroAbout" },
  { id: "supertonic", name: "Supertonic", about: "speechSettings.supertonicAbout" },
];
const RATES: [number, string][] = [
  [0.85, "speechSettings.rates.slower"],
  [1, "speechSettings.rates.normal"],
  [1.2, "speechSettings.rates.faster"],
  [1.4, "speechSettings.rates.fast"],
];
/** What "Play sample" says, in the language the voice is picked for (not the page's: it's the voice's own language). */
const SAMPLE = {
  en: "Good evening. This is how I sound reading an answer.",
  de: "Guten Abend. So klinge ich, wenn ich eine Antwort vorlese.",
};
/** A voice's label, by its accent and gender (keys written out, so each language words it its own way). */
const LABELS: Record<string, string> = {
  "British female": "speechSettings.voiceLabel.britishFemale",
  "British male": "speechSettings.voiceLabel.britishMale",
  "American female": "speechSettings.voiceLabel.americanFemale",
  "American male": "speechSettings.voiceLabel.americanMale",
};
/** A voice as the menu lists it: "George, British, male"; Supertonic's have only their number. */
const label = (v: Voice, t: TFunction<"voice">) =>
  !v.accent
    ? v.name
    : LABELS[`${v.accent} ${v.gender}`]
      ? t(LABELS[`${v.accent} ${v.gender}`], { name: v.name })
      : `${v.name}, ${v.accent}, ${v.gender}`;
const engineName = (e: Engine) => (e === "kokoro" ? "Kokoro" : "Supertonic");

export function SpeechSettings() {
  const { t } = useTranslation("voice");
  const s = useSpeech();
  const [error, setError] = useState("");
  const d = s?.download,
    fetching = !!d && !d.error;
  const [voices, setVoices] = useState<Voice[]>([]);
  useEffect(() => {
    fetch("/api/voice/voices")
      .then((r) => r.json())
      .then(setVoices, () => {});
  }, [s?.installed, s?.kokoro?.installed, s?.ready]);
  // While it downloads, the bar follows along.
  useEffect(() => {
    if (!fetching) return;
    const t = setInterval(() => call("GET", "/speech").then(setSpeechState, () => {}), 700);
    return () => clearInterval(t);
  }, [fetching]);
  const act = (p: Promise<SpeechState>) => {
    setError("");
    p.then(setSpeechState, (x) => setError((x as Error).message));
  };
  const change = (patch: Partial<Pick<SpeechState, "voice" | "voiceDe" | "rate" | "auto">>) =>
    act(call("PUT", "/speech", patch));
  const engineToo = !!s && !s.voiceEngine.installed && !!s.voiceEngine.size;
  /** Where a download comes from and how big it is, a whole sentence per case. */
  const download = (e: Engine, size: number) => {
    const o = { size: mb(size), engine: mb(s?.voiceEngine.size || 0) };
    return e === "kokoro"
      ? engineToo
        ? t("download.hfGithubEngine", o)
        : t("download.hfGithub", o)
      : engineToo
        ? t("download.hfEngine", o)
        : t("download.hf", o);
  };
  const info = (e: Engine) => (!s ? null : e === "kokoro" ? s.kokoro : { installed: s.installed, size: s.size });
  const usable = voices.filter((v) => v.installed);

  return (
    <div className="box ai-set">
      <span className="muted small">{t("speechSettings.lead")}</span>
      {ENGINES.map((m) => {
        const it = info(m.id),
          mine = d?.model === m.id;
        return (
          <div className="voice-model" key={m.id}>
            <span>
              <b>{m.name}</b>
              <br />
              <span className="muted small">
                {t(m.about)}
                {it?.installed ? "" : ` ${download(m.id, it?.size || 0)}`}
              </span>
            </span>
            {s && !it?.installed && !(fetching && mine) && (
              <div className="row">
                <button
                  type="button"
                  className="btn small"
                  disabled={fetching}
                  onClick={() => act(call("POST", `/${m.id}`))}
                >
                  <Download />{" "}
                  {mine && d?.error ? t("common:actions.tryAgain") : t("download.button", { name: m.name })}
                </button>
              </div>
            )}
            {fetching && mine && d && (
              <div className="row">
                <div className="bar grow">
                  <span>
                    <LoaderCircle className="spin" />{" "}
                    {d.stage === "engine" ? t("download.progressEngine") : t("download.progress", { name: m.name })}
                  </span>
                  <i>
                    <em style={{ width: `${d.total ? (d.received / d.total) * 100 : 0}%` }} />
                  </i>
                  <b>
                    {d.total
                      ? t("download.received", { received: mb(d.received), total: mb(d.total) })
                      : mb(d.received)}
                  </b>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  title={t("download.stopTip")}
                  onClick={() => act(call("DELETE", `/${m.id}`))}
                >
                  <X />
                </button>
              </div>
            )}
            {mine && d?.error && (
              <span className="msg-error">
                <TriangleAlert /> {d.error}
              </span>
            )}
            {it?.installed && (
              <div className="row">
                <span className="muted small">
                  {t("download.done", { size: mb(it.size) })}
                  {!s?.voiceEngine.installed ? ` ${t("download.engineMissing")}` : ""}
                </span>
                <span className="fill" />
                {!s?.voiceEngine.installed && (
                  <button
                    type="button"
                    className="btn small"
                    disabled={fetching}
                    onClick={() => act(call("POST", `/${m.id}`))}
                  >
                    <Download /> {t("download.getEngine", { size: mb(s?.voiceEngine.size || 0) })}
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  title={t("download.deleteTip", { name: m.name })}
                  onClick={() => {
                    stopSpeaking();
                    act(call("DELETE", `/${m.id}`));
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            )}
          </div>
        );
      })}
      {s?.ready && (
        <>
          <div className="ai-set-rows">
            <div className="ai-set-row">
              <span>{t("speechSettings.english")}</span>
              <VoicePick
                voices={usable}
                lang="en"
                value={s.voice}
                rate={s.rate}
                onChange={(voice) => change({ voice })}
              />
            </div>
            <div className="ai-set-row">
              <span>{t("speechSettings.german")}</span>
              {s.installed ? (
                <VoicePick
                  voices={usable.filter((v) => v.languages.includes("de"))}
                  lang="de"
                  value={s.voiceDe}
                  rate={s.rate}
                  onChange={(voiceDe) => change({ voiceDe })}
                />
              ) : (
                <span className="muted small">{t("speechSettings.noGerman")}</span>
              )}
            </div>
            <div className="ai-set-row">
              <span>{t("speechSettings.speed")}</span>
              <div className="seg" role="group" aria-label={t("speechSettings.speedAria")}>
                {RATES.map(([r, n]) => (
                  <button
                    type="button"
                    key={r}
                    className={s.rate === r ? "on" : ""}
                    aria-pressed={s.rate === r}
                    onClick={() => change({ rate: r })}
                  >
                    {t(n)}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <label className="check">
            <input type="checkbox" checked={s.auto} onChange={(e) => change({ auto: e.target.checked })} />{" "}
            {t("speechSettings.auto")}
          </label>
        </>
      )}
      {error && (
        <span className="msg-error">
          <TriangleAlert /> {error}
        </span>
      )}
    </div>
  );
}

/** The voice for a language: a menu of those downloaded, by engine (Kokoro's by accent), each with "Hear it" (a
 *  sentence in that language). */
function VoicePick({
  voices,
  lang,
  value,
  rate,
  onChange,
}: {
  voices: Voice[];
  lang: "en" | "de";
  value: string;
  rate: number;
  onChange: (id: string) => void;
}) {
  const { t } = useTranslation("voice");
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [hearing, setHearing] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const picked = voices.find((v) => v.id === value);
  const groups: [string, Voice[]][] = (
    [
      [t("speechSettings.groups.kokoroBritish"), voices.filter((v) => v.engine === "kokoro" && v.accent === "British")],
      [
        t("speechSettings.groups.kokoroAmerican"),
        voices.filter((v) => v.engine === "kokoro" && v.accent === "American"),
      ],
      [
        t("speechSettings.groups.supertonicFemale"),
        voices.filter((v) => v.engine === "supertonic" && v.gender === "female"),
      ],
      [
        t("speechSettings.groups.supertonicMale"),
        voices.filter((v) => v.engine === "supertonic" && v.gender === "male"),
      ],
    ] as [string, Voice[]][]
  ).filter(([, vs]) => vs.length);
  useEffect(
    () =>
      onSpeaking((on) => {
        if (!on) setHearing(null);
      }),
    [],
  );
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    // (Escape closes the menu, not the settings window it's in.)
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        setOpen(false);
        wrap.current?.querySelector("button")?.focus();
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);
  // Whichever side has more room, and the room it has: the menu's list shrinks and scrolls inside.
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const menu = wrap.current.querySelector<HTMLElement>(".menu");
    if (!menu) return;
    const r = wrap.current.getBoundingClientRect(),
      box = (wrap.current.closest(".set-body") || document.documentElement).getBoundingClientRect();
    const above = r.top - box.top,
      below = box.bottom - r.bottom,
      upward = above > below;
    setUp(upward);
    menu.style.setProperty("--menu-room", `${Math.max((upward ? above : below) - 8, 120)}px`);
  }, [open]);
  const hear = (id: string) => {
    if (hearing === id) {
      stopSpeaking();
      return;
    }
    setHearing(id);
    void speak(SAMPLE[lang], { voice: id, rate, lang, interrupt: true }).then(() =>
      setHearing((h) => (h === id ? null : h)),
    );
  };
  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
    wrap.current?.querySelector("button")?.focus();
  };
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
      <button
        type="button"
        className={`btn ai-model${open ? " open" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span>
          {picked ? t("speechSettings.picked", { voice: picked.name, engine: engineName(picked.engine) }) : value}
        </span>
        <ChevronDown />
      </button>
      {open && (
        <div className={`menu ${up ? "up" : "down"}`} role="listbox">
          <div className="menu-list">
            {groups.map(([g, vs]) => (
              <div key={g}>
                <div className="menu-head">
                  <span>{g}</span>
                </div>
                {vs.map((v) => (
                  <div key={v.id} className={`menu-item speech-voice${v.id === value ? " on" : ""}`}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={v.id === value}
                      className="speech-voice-pick"
                      onClick={() => choose(v.id)}
                    >
                      <span className="grow">{label(v, t)}</span>
                      {v.id === value ? <Check className="tick" /> : <span className="tick" />}
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => hear(v.id)}
                      title={hearing === v.id ? t("common:actions.stop") : t("speechSettings.playSample")}
                    >
                      {hearing === v.id ? <Square /> : <Volume2 />}
                    </button>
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
