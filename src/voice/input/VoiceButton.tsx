// Voice input's microphone button in the message box: records or stops, shows how loud and how long while it records,
// and how far the speech model is while it's fetched the first time.
import type { RefObject } from "react";
import { LoaderCircle, Mic } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../i18n/format";
import { api, type State } from "./rec";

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
      onPointerEnter={() => {
        if (state === "idle") void api("/warm").catch(() => {});
      }}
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
          {t("input.downloading", { percent: formatNumber(got || 0, { style: "percent" }) })}
        </span>
      )}
    </button>
  );
}
