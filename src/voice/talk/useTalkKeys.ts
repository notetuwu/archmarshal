// One conversation's keys and push to talk: talking cuts off what's being said and written, and Ctrl+Space anywhere on
// the page (while it listens all the time) stops the reply, or unmutes a muted microphone.
import { useEffect, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { TalkActs } from "./acts";
import type { TalkCore } from "./core";
import type { VoiceLike } from "./types";

export function useTalkKeys(
  c: TalkCore,
  a: TalkActs,
  {
    on,
    active,
    always,
    muted,
    setMuted,
    voice,
  }: {
    on: boolean;
    active: boolean;
    always: boolean;
    muted: boolean;
    setMuted: (m: boolean) => void;
    voice: VoiceLike;
  },
) {
  const { now, setNote } = c;
  const { cutIn, hush, silence } = a;
  // Talking cuts off what's being said and what's being written (the key, or the microphone's button).
  const pushing = on && (voice.state === "asking" || voice.state === "recording");
  useEffect(() => {
    if (pushing && active) {
      setNote("");
      cutIn();
    }
  }, [pushing]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl+Space anywhere on the page, while it listens all the time: stops the reply (and unmutes a muted microphone).
  const stopAll = () => {
    hush();
    if (now.current.busy) {
      silence();
      now.current.stopReply();
    }
  };
  const keys = (e: ReactKeyboardEvent | KeyboardEvent): boolean => {
    if (!on || !active || !always || e.code !== "Space" || !e.ctrlKey || e.altKey || e.metaKey) return false;
    e.preventDefault();
    if (e.repeat) return true;
    if (muted) setMuted(false);
    else stopAll();
    return true;
  };
  useEffect(() => {
    if (!on || !active || !always) return;
    const down = (e: KeyboardEvent) => {
      if (e.code === "Space" && e.ctrlKey && !e.defaultPrevented) keys(e);
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }); // (every render: `keys` sees the state of now)
  return { stopAll, keys };
}
