// What a conversation's bar (and the island) says it's doing: its icon, its words, whether the meter shows, and its
// kind, from what the microphone, the voice and the turn are doing.
import { AudioLines, LoaderCircle, Mic, MicOff, TriangleAlert, Volume2 } from "lucide-react";
import type { TFunction } from "i18next";
import type { Hearing } from "../listen";
import type { Conversation } from "./types";

export type Shown = [typeof Mic, string, boolean, Conversation["kind"]];

export function talkStatus(
  t: TFunction<"voice">,
  s: {
    active: boolean;
    always: boolean;
    hear: { s: Hearing; note?: string } | null;
    muted: boolean;
    wrapping: boolean;
    phase: string;
    heardText: string;
    speaking: boolean;
    busy: boolean;
    says: string | undefined;
    note: string;
    voiceState: string;
  },
): Shown {
  const { active, always, hear, muted, wrapping, phase, heardText, speaking, busy, says, note, voiceState } = s;
  const ptt = voiceState === "recording" || voiceState === "asking";
  const err = hear?.s === "error";
  return !active
    ? [AudioLines, t("talk.status.paused"), false, "paused"]
    : always
      ? err
        ? [TriangleAlert, hear!.note || t("talk.status.micError"), false, "warn"]
        : muted
          ? [MicOff, t("talk.status.muted"), false, "muted"]
          : !hear || hear.s === "opening"
            ? [LoaderCircle, t("talk.status.opening"), false, "opening"]
            : wrapping && !phase
              ? [LoaderCircle, t("talk.status.getting"), false, "getting"]
              : phase
                ? [
                    Mic,
                    heardText ? t("talk.status.hearingText", { heard: heardText }) : t("talk.status.hearing"),
                    true,
                    "hearing",
                  ]
                : speaking
                  ? [Volume2, t("talk.status.speaking"), false, "speaking"]
                  : busy
                    ? [LoaderCircle, says || t("talk.status.thinking"), false, "thinking"]
                    : note
                      ? [TriangleAlert, note, false, "warn"]
                      : [Mic, t("talk.status.listening"), true, "listening"]
      : ptt
        ? [Mic, voiceState === "asking" ? t("talk.status.opening") : t("talk.status.recording"), true, "hearing"]
        : voiceState === "wrapping"
          ? [LoaderCircle, t("talk.status.getting"), false, "getting"]
          : busy
            ? [LoaderCircle, says || t("talk.status.thinking"), false, "thinking"]
            : speaking
              ? [Volume2, t("talk.status.speaking"), false, "speaking"]
              : note
                ? [TriangleAlert, note, false, "warn"]
                : [AudioLines, t("talk.status.push"), false, "push"];
}
