// The manner menu, as the voices' menu is: the presets (each with Hear it), the person's own, and "Write your own".
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Check, ChevronDown, Plus, Square, Volume2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MANNERS, OWN_COUNT, type MannerPreset } from "../../../shared/manner";
import { onSpeaking, speak, stopSpeaking } from "../talkSpeech";
import type { TalkPrefs } from "./prefs";
import { presetAbout, presetName, presetSample, shownMannerName } from "./presets";

/** The manner, as the voices' menu is: the presets (each with Hear it), the person's own, and "Write your own". */
export function MannerPick({
  p,
  voice,
  onPick,
  onNew,
}: {
  p: TalkPrefs;
  voice: boolean;
  onPick: (manner: string) => void;
  onNew: () => void;
}) {
  const { t } = useTranslation("voice");
  const [open, setOpen] = useState(false),
    [up, setUp] = useState(false),
    [hearing, setHearing] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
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
  const hear = (m: MannerPreset) => {
    if (hearing === m.id) {
      stopSpeaking();
      return;
    }
    setHearing(m.id);
    void speak(presetSample(m, p.address), { interrupt: true }).finally(() =>
      setHearing((h) => (h === m.id ? null : h)),
    );
  };
  const choose = (manner: string) => {
    onPick(manner);
    setOpen(false);
    wrap.current?.querySelector("button")?.focus();
  };
  const arrows = (e: ReactKeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [...(wrap.current?.querySelectorAll<HTMLElement>(".speech-voice-pick, .menu-item.foot") || [])];
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + items.length) % items.length].focus();
  };
  const item = (id: string, name: string, about: string, preset?: MannerPreset) => (
    <div key={id} className={`menu-item speech-voice${p.manner === id ? " on" : ""}`}>
      <button
        type="button"
        role="option"
        aria-selected={p.manner === id}
        className="speech-voice-pick"
        title={about}
        onClick={() => choose(id)}
      >
        <span className="grow">{name}</span>
        {p.manner === id ? <Check className="tick" /> : <span className="tick" />}
      </button>
      {preset && voice && (
        <button
          type="button"
          className="icon-btn"
          onClick={() => hear(preset)}
          title={hearing === id ? t("common:actions.stop") : t("manner.playSample")}
        >
          {hearing === id ? <Square /> : <Volume2 />}
        </button>
      )}
    </div>
  );
  return (
    <div className="menu-wrap ai-model-wrap" ref={wrap} onKeyDown={arrows}>
      <button
        type="button"
        className={`btn ai-model${open ? " open" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span>{shownMannerName(p)}</span>
        <ChevronDown />
      </button>
      {open && (
        <div className={`menu ${up ? "up" : "down"}`} role="listbox">
          <div className="menu-list">
            <div className="menu-head">
              <span>{t("manner.presetsHead")}</span>
            </div>
            {MANNERS.map((m) => item(m.id, presetName(m), presetAbout(m), m))}
            {p.own.length > 0 && (
              <div className="menu-head">
                <span>{t("manner.yoursHead")}</span>
              </div>
            )}
            {p.own.map((m) => item(`own:${m.id}`, m.name, m.text || t("manner.empty")))}
          </div>
          {p.own.length < OWN_COUNT && (
            <button
              type="button"
              className="menu-item foot"
              onClick={() => {
                onNew();
                setOpen(false);
              }}
            >
              <Plus />
              <span className="grow">{t("manner.newFrom", { name: shownMannerName(p) })}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
