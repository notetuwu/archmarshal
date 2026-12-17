// Stopping a turn, voice input into the box, and conversation mode (voice/Talk.tsx), which sends what was said.
import { useRef } from "react";
import { post } from "../api";
import { useVoice } from "../voice/Voice";
import { useReadAlong } from "../voice/ReadAloud";
import { useTalk } from "../voice/Talk";
import type { C2 } from "./ctx";
import type { Late } from "./late";
import { MOST_TYPED } from "./helpers";

export function useVoiceTalk(c: C2, late: Late) {
  const { id, stop, messages, readKey, hidden, talkNow, box, setFileNote, setText, inProject, agent } = c;
  const { model, models, busy, onOpenSettings, viaRun } = c;
  /** Stop: a turn that runs on the server is told to stop there; one this page streams itself ends with the stream. */
  const stopTurn = () => {
    if (id.current) post(`/api/runs/${id.current}/stop`, {}).catch(() => stop.current?.abort());
    else stop.current?.abort();
  };
  // (Not while conversation mode is on: it speaks the reply itself, and the two would say it twice.)
  useReadAlong(messages, readKey, hidden || !!talkNow.current?.on);
  /** Voice input (voice/Voice.tsx): what was said goes into the box where the cursor is, with a space after it. */
  // (In conversation mode what the microphone has to say shows in the mode's bar, where the person is looking.)
  const voice = useVoice({
    box,
    onNote: (n) => {
      if (talkNow.current?.on) talkNow.current.note(n);
      else setFileNote(n);
    },
    whole: !!talkNow.current?.on,
    onLevel: (v) => talkNow.current?.level(v),
    onText: (said, { from, to }) => {
      if (talkNow.current?.on) return talkNow.current.heard(said);
      let caret = 0;
      setText((now) => {
        const before = now.slice(0, Math.min(from, now.length)),
          after = now.slice(Math.min(to, now.length));
        const put = `${before && !/\s$/.test(before) ? " " : ""}${said} `;
        caret = before.length + put.length;
        return (before + put + after).slice(0, MOST_TYPED);
      });
      requestAnimationFrame(() => {
        box.current?.focus();
        box.current?.setSelectionRange(caret, caret);
      });
    },
  });
  // (With Code on there is no Agent switch: the conversation has its tools and tasks.)
  const codeOn = useRef(!!inProject);
  const talk = useTalk({
    agent: agent || codeOn.current,
    chatId: id.current,
    paceKey: readKey,
    model,
    models,
    busy,
    messages,
    voice,
    onOpenSettings,
    send: (said, news) => {
      const why = !model
        ? ("noModel" as const)
        : busy && (!viaRun.current || !id.current)
          ? ("busy" as const)
          : undefined;
      if (!why) void late.send(said, [], undefined, undefined, news);
      return why;
    },
    redo: (at, said) => {
      if (!late.canEdit(at)) return false;
      void late.send(said, [], at, true);
      return true;
    },
    stopReply: () => stopTurn(),
  });
  talkNow.current = talk;
  return { stopTurn, voice, codeOn, talk };
}
