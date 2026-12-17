// Settings → Voice → Reading aloud: the two voice engines, each a download (server/speech/, kokoro.ts), the voice
// that reads English and the one that reads German, how fast, and whether answers are read by themselves. Like voice
// input, nothing of it comes with the app; the first download also brings the voice engine when voice input hasn't
// brought it already.
import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { setSpeechState, useSpeech, type SpeechState } from "../../../voice/speak";
import { EngineRow } from "./EngineRow";
import { VoicePick } from "./VoicePick";
import { call, ENGINES, RATES, type Voice } from "./voices";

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
  const usable = voices.filter((v) => v.installed);

  return (
    <div className="box ai-set">
      <span className="muted small">{t("speechSettings.lead")}</span>
      {ENGINES.map((m) => (
        <EngineRow key={m.id} m={m} s={s} act={act} />
      ))}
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
