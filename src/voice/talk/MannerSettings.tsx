// Settings → Conversation mode → Manner: the manner picked (MannerPick.tsx), what it calls the person, a preset's line
// and sample, and the words of the person's own manner.
import { useEffect, useRef, useState } from "react";
import { Trash2, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ADDRESS_MOST, MANNERS, NAME_MOST, OWN_COUNT, OWN_MOST, type MannerPreset } from "../../../shared/manner";
import { askConfirm } from "../../Ask";
import { onSpeaking, speak, stopSpeaking, voiceReady } from "../talkSpeech";
import { MannerPick } from "./MannerPick";
import { changeOwnManner, deleteOwnManner, newOwnManner } from "./ownManners";
import { ownInUse, setTalkPrefs, useTalkPrefs } from "./prefs";
import { presetAbout, presetSample } from "./presets";

/** Settings → Conversation mode → Manner: how it speaks (a preset or one of the person's own), what it calls them, and
 *  their own manners' words. Saved as they're changed; typing shows "Saved" a moment after the last key. */
export function MannerSettings({ onNote }: { onNote: (note: string) => void }) {
  const { t } = useTranslation("voice");
  const p = useTalkPrefs(),
    own = ownInUse(p),
    preset = MANNERS.find((m) => m.id === p.manner);
  const [voice, setVoice] = useState(false),
    [hearing, setHearing] = useState(false);
  useEffect(() => {
    void voiceReady().then(setVoice);
    return onSpeaking((on) => {
      if (!on) setHearing(false);
    });
  }, []);
  const typed = useRef(0);
  const saved = (now = false) => {
    window.clearTimeout(typed.current);
    if (now) onNote(t("common:actions.saved"));
    else typed.current = window.setTimeout(() => onNote(t("common:actions.saved")), 700);
  };
  const hear = (m: MannerPreset) => {
    if (hearing) {
      stopSpeaking();
      setHearing(false);
      return;
    }
    setHearing(true);
    void speak(presetSample(m, p.address), { interrupt: true }).finally(() => setHearing(false));
  };
  const name = own?.name.trim().toLowerCase();
  const taken =
    !!own &&
    (!name ||
      MANNERS.some((m) => m.name.toLowerCase() === name) ||
      p.own.some((m) => m.id !== own.id && m.name.trim().toLowerCase() === name));
  return (
    <div className="box ai-set">
      <span className="muted small">{t("manner.lead")}</span>
      <div className="ai-set-rows">
        <div className="ai-set-row">
          <span>{t("manner.label")}</span>
          <MannerPick
            p={p}
            voice={voice}
            onPick={(manner) => {
              setTalkPrefs({ manner });
              saved(true);
            }}
            onNew={() => {
              newOwnManner();
              saved(true);
            }}
          />
        </div>
        <div className="ai-set-row">
          <span>{t("manner.address")}</span>
          <input
            className="talk-callme"
            value={p.address}
            maxLength={ADDRESS_MOST}
            placeholder={t("manner.addressPlaceholder")}
            aria-label={t("manner.address")}
            onChange={(e) => {
              setTalkPrefs({ address: e.target.value });
              saved();
            }}
          />
        </div>
      </div>
      {!own && preset && (
        <div className="row">
          <span className="muted small grow">{presetAbout(preset)}</span>
          {voice && (
            <button type="button" className="link-btn" onClick={() => hear(preset)}>
              {hearing ? t("common:actions.stop") : t("manner.playSample")}
            </button>
          )}
          {p.own.length < OWN_COUNT && (
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                newOwnManner();
                saved(true);
              }}
            >
              {t("manner.customize")}
            </button>
          )}
        </div>
      )}
      {own && (
        <>
          <label className="field">
            {t("manner.name")}
            <input
              value={own.name}
              maxLength={NAME_MOST}
              onChange={(e) => {
                changeOwnManner(own.id, { name: e.target.value });
                saved();
              }}
            />
          </label>
          {taken && (
            <span className="ai-set-warn">
              <TriangleAlert />
              {own.name.trim() ? t("manner.nameTaken") : t("manner.nameEmpty")}
            </span>
          )}
          <label className="field">
            {t("manner.text")}
            <textarea
              rows={4}
              value={own.text}
              maxLength={OWN_MOST}
              placeholder={t("manner.textPlaceholder")}
              onChange={(e) => {
                changeOwnManner(own.id, { text: e.target.value });
                saved();
              }}
            />
          </label>
          <div className="row">
            <span className="muted small grow">{t("manner.charCount", { count: own.text.length, max: OWN_MOST })}</span>
            <button
              type="button"
              className="icon-btn"
              title={t("manner.deleteTip", { name: own.name })}
              onClick={async () => {
                if (
                  await askConfirm({
                    ask: t("manner.deleteConfirm", { name: own.name }),
                    ok: t("common:actions.delete"),
                    danger: true,
                  })
                ) {
                  deleteOwnManner(own.id);
                  saved(true);
                }
              }}
            >
              <Trash2 />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
