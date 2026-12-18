// Voice input's microphone button in the message box: records or stops, shows how loud and how long while it records,
// and that the speech model is loading (only when voice is used; it's let go ten minutes after).
import type { RefObject } from "react";
import { LoaderCircle, Mic } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { State } from "./rec";

export function VoiceButton({
  btn,
  state,
  secs,
  got,
  start,
  stop,
}: {
  btn: RefObject<HTMLButtonElement | null>;
  state: State;
  secs: number;
  got: number | null;
  start: () => void;
  stop: () => void;
}) {
  const { t } = useTranslation("voice");
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`,
    getting = got !== null && (state === "recording" || state === "wrapping");
  return (
    <button
      type="button"
      ref={btn}
      className={`cp-tool cp-voice${state === "recording" ? " rec" : state !== "idle" ? " busy" : ""}`}
      aria-pressed={state === "recording"}
      disabled={state === "wrapping"}
      onClick={() => (state === "recording" || state === "asking" ? stop() : start())}
      title={getting ? t("input.downloadingTip") : state === "recording" ? t("input.recordingTip") : t("input.tip")}
    >
      {state === "wrapping" || state === "asking" ? <LoaderCircle className="spin" /> : <Mic />}
      {state === "recording" && (
        <>
          <span className="cp-voice-meter" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          <span className="cp-voice-time">{clock}</span>
        </>
      )}
      {getting && (
        <span className="cp-voice-say">
          <LoaderCircle className="spin" />
          {t("input.downloading")}
        </span>
      )}
    </button>
  );
}
