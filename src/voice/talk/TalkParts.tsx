// The small parts conversation mode shows in the message box: its switch (TalkButton), the level meter (Meter), and
// the microphone while it listens all the time (TalkMic).
import type { RefObject } from "react";
import { AudioLines, Mic, MicOff } from "lucide-react";
import { useTranslation } from "react-i18next";

/** The switch beside the microphone that turns conversation mode on and off. */
export function TalkButton({ on, toggle }: { on: boolean; toggle: () => void }) {
  const { t } = useTranslation("voice");
  return (
    <button
      type="button"
      className={`cp-tool cp-mode cp-talk${on ? " on" : ""}`}
      aria-pressed={on}
      onClick={() => toggle()}
      title={on ? t("talk.leaveTip") : t("talk.tip")}
    >
      <AudioLines />
      <span className="cp-label">{t("talk.label")}</span>
    </button>
  );
}

/** How loud it is: four bars, moved by the `--level` the listener sets. */
export function Meter() {
  return (
    <span className="cp-voice-meter" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

/** The message box's microphone while it listens all the time: shows it's open and how loud, and mutes it. */
export function TalkMic({
  micEl,
  listening,
  hearing,
  muted,
  setMuted,
}: {
  micEl: RefObject<HTMLButtonElement | null>;
  listening: boolean;
  /** What the listener is doing (undefined: not opened). */
  hearing: string | undefined;
  muted: boolean;
  setMuted: (f: (m: boolean) => boolean) => void;
}) {
  const { t } = useTranslation("voice");
  return (
    <button
      type="button"
      ref={micEl}
      className={`cp-tool cp-voice${listening && hearing !== "error" ? " rec" : ""}`}
      aria-pressed={!muted}
      onClick={() => setMuted((m) => !m)}
      title={muted ? t("talk.unmute") : t("talk.mute")}
    >
      {muted ? <MicOff /> : <Mic />}
      {listening && hearing === "listening" && <Meter />}
    </button>
  );
}
