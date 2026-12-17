// The bar's "with" button and its menu: the model that talks and its manner, said in the bar and picked there (it's
// easy to take the chat's own model, in the message box, which does the tasks, for the one that's talked with).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MANNERS } from "../../../shared/manner";
import type { ModelList } from "../../../shared/types";
import { setTalkPrefs, type TalkPrefs } from "./prefs";
import { presetAbout, presetName, shownMannerName } from "./presets";

export function TalkWith({
  p,
  talker,
  model,
  models,
  nameOf,
}: {
  p: TalkPrefs;
  talker: string;
  model: string;
  models: ModelList;
  nameOf: (id: string) => string;
}) {
  const { t } = useTranslation("voice");
  const [pick, setPick] = useState(false);
  const withEl = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!pick) return;
    const out = (e: Event) => {
      if (!withEl.current?.contains(e.target as Node)) setPick(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPick(false);
    };
    document.addEventListener("pointerdown", out, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", out, true);
      document.removeEventListener("keydown", esc, true);
    };
  }, [pick]);
  // (The menu stays in the window: moved left when the button sits far right, and no taller than the room above it.)
  useLayoutEffect(() => {
    const m = pick ? withEl.current?.querySelector<HTMLElement>(".menu") : null;
    if (!m || !withEl.current) return;
    m.style.setProperty("--menu-room", `${Math.max(withEl.current.getBoundingClientRect().top - 16, 160)}px`);
    const over = m.getBoundingClientRect().right - (window.innerWidth - 8);
    if (over > 0) m.style.setProperty("--menu-left", `${-over}px`);
  }, [pick]);
  return (
    <span className="talk-with" ref={withEl}>
      <button
        type="button"
        className="link-btn"
        aria-haspopup="menu"
        aria-expanded={pick}
        onClick={() => setPick(!pick)}
        title={t("talk.pickTip")}
      >
        {p.manner !== "plain"
          ? t("talk.withManner", { model: nameOf(talker), manner: shownMannerName(p) })
          : t("talk.with", { model: nameOf(talker) })}
      </button>
      {pick && (
        <div className="menu up" role="menu">
          {/* (Its manner first, a short list, from the next reply on: Settings → Conversation mode has the rest.) */}
          <div className="menu-head">
            <span>{t("talk.mannerHead")}</span>
          </div>
          {[
            ...MANNERS.map((m) => [m.id, presetName(m), presetAbout(m)]),
            ...p.own.map((m) => [`own:${m.id}`, m.name, t("talk.ownManner")]),
          ].map(([id, name, about]) => (
            <button
              key={id}
              type="button"
              role="menuitem"
              title={about}
              className={`menu-item${p.manner === id ? " on" : ""}`}
              onClick={() => {
                setTalkPrefs({ manner: id });
                setPick(false);
              }}
            >
              <span className="grow">{name}</span>
            </button>
          ))}
          <div className="menu-head">
            <span>{t("talk.modelHead")}</span>
          </div>
          <button
            type="button"
            role="menuitem"
            className={`menu-item${!p.model ? " on" : ""}`}
            onClick={() => {
              setTalkPrefs({ model: "" });
              setPick(false);
            }}
          >
            <span className="grow">{t("talk.chatModel", { model: nameOf(model) })}</span>
          </button>
          {models.models.map((m) => (
            <button
              key={m.id}
              type="button"
              role="menuitem"
              className={`menu-item${p.model === m.id ? " on" : ""}`}
              onClick={() => {
                setTalkPrefs({ model: m.id });
                setPick(false);
              }}
            >
              <span className="grow">{m.name}</span>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
