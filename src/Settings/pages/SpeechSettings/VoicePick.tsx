// The voice that reads a language: a menu of the voices downloaded, by engine (Kokoro's by accent), each with a
// sample to hear in that language.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, Square, Volume2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { onSpeaking, speak, stopSpeaking } from "../../../voice/speak";
import { engineName, label, SAMPLE, type Voice } from "./voices";

/** The voice for a language: a menu of those downloaded, by engine (Kokoro's by accent), each with "Hear it" (a
 *  sentence in that language). */
export function VoicePick({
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
