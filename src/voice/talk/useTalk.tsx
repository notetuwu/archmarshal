// One chat's conversation mode (useTalk, Talk.tsx says what it does): its state, put together from the parts in this
// folder: what's said and sent (acts.ts), listening (useListening), keys and push to talk (useTalkKeys), the replies
// spoken (useReplies), the tasks' news (useTaskNews), what a turn is sent with (useTurn), the bar (TalkBar.tsx) and
// what the island shows (usePublish).
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { shortModel } from "../../modelName";
import { talkLog } from "../listen";
import { isSpeaking, onSpeaking, stopSpeaking } from "../talkSpeech";
import { talkActs } from "./acts";
import { talkToggle } from "./toggle";
import { useTalkRefs, type TalkCore } from "./core";
import { hold, useHolder, useHoldWhileOn } from "./holder";
import { setTalkPrefs, useTalkPrefs } from "./prefs";
import { talkStatus } from "./status";
import { onIn } from "./store";
import { TalkBar } from "./TalkBar";
import { TalkButton, TalkMic } from "./TalkParts";
import type { Conversation, TalkProps } from "./types";
import { useListening } from "./useListening";
import { usePublish } from "./usePublish";
import { useReplies } from "./useReplies";
import { useTalkKeys } from "./useTalkKeys";
import { useTaskNews } from "./useTaskNews";
import { useTurn } from "./useTurn";

export function useTalk(props: TalkProps) {
  const { agent, chatId, paceKey, model, models, busy, messages, voice, send, redo, stopReply, onOpenSettings } = props;
  const { t } = useTranslation("voice");
  const p = useTalkPrefs();
  const refs = useTalkRefs(),
    { lis } = refs;
  const [on, setOn] = useState(() => !!chatId && onIn.has(chatId));
  const talker = p.model && models.models.some((m) => m.id === p.model) ? p.model : model;
  const [speaking, setSpeaking] = useState(isSpeaking());
  const spokeAt = useRef(0);
  useEffect(
    () =>
      onSpeaking((s) => {
        if (!s) spokeAt.current = Date.now();
        setSpeaking(s);
      }),
    [],
  );
  // (In the log, for the times from what was heard to the first word spoken and to the end of the turn.)
  useEffect(() => {
    if (on && active) talkLog(speaking ? "voice-on" : "voice-off", "", lis.current?.at);
  }, [speaking]); // eslint-disable-line react-hooks/exhaustive-deps
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (wasBusy.current && !busy && on && active) talkLog("turn-end", "", lis.current?.at);
    wasBusy.current = busy;
  }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps
  /** No voice to speak with: the replies are text, said once in the bar. */
  const [textOnly, setTextOnly] = useState(false);
  /** The microphone closed by the person, the mode still on. */
  const [muted, setMuted] = useState(false);
  /** The answers from this one on are spoken (those before the mode was on aren't). A chat shown again in the mode
   *  starts with the answer being written when it's loaded, if one is. */
  const from = useRef(on ? -1 : 0);
  if (from.current < 0 && messages.length) {
    const last = messages[messages.length - 1];
    from.current = last.role === "assistant" && (last.live || last.writing) ? messages.length - 1 : messages.length;
  }
  const me = useRef(Symbol("talk")).current;
  const held = useHolder();
  const active = on && held === me;
  useHoldWhileOn(on, chatId, me);
  /** Something to say in the bar (a recording that heard nothing, say). */
  const [note, setNote] = useState("");
  refs.now.current = { on, busy, voice, speaking, chatId, send, redo, stopReply, messages, active, deaf: p.deaf };
  const c: TalkCore = { ...refs, me, spokeAt, from, setNote };
  const a = talkActs(c);
  const listening = active && p.always && !muted;
  const { hear, phase, heardText, wrapping, setRetry, level, barEl, micEl } = useListening(c, a, listening);
  const { stopAll, keys } = useTalkKeys(c, a, { on, active, always: p.always, muted, setMuted, voice });
  useReplies(c, a, { on, active, held, messages, paceKey, failedSay: t("talk.failedSay") });
  const { tasks, touched, setNews, openChat } = useTaskNews(c, {
    on,
    active,
    busy,
    voice,
    speaking,
    phase,
    wrapping,
    chatId,
  });
  const { turn, heard } = useTurn(c, a, { on, active, busy, chatId, talker, agent, model, p });

  const toggle = talkToggle(c, { on, active, messages, chatId, voice, setOn, setMuted, setTextOnly, setNews });

  // ---- What shows ----
  const says = messages.at(-1)?.live ? messages.at(-1)?.says : "";
  const shown = talkStatus(t, {
    active,
    always: p.always,
    hear,
    muted,
    wrapping,
    phase,
    heardText,
    speaking,
    busy,
    says,
    note,
    voiceState: voice.state,
  });
  const [, words, , kind] = shown;
  const nameOf = (id: string) =>
    shortModel(
      models.models.find((m) => m.id === id)?.name || id.slice(id.indexOf("::") + 2),
      models.models.map((m) => m.name),
    ) || t("talk.noModel");
  const shownTasks = tasks.filter((t) => t.state !== "idle" || touched.current.has(t.chatId)).slice(-4);
  const device = lis.current?.device;
  const button = <TalkButton on={on} toggle={() => toggle()} />;
  /** The message box's microphone while it listens all the time. */
  const mic =
    on && active && p.always ? (
      <TalkMic micEl={micEl} listening={listening} hearing={hear?.s} muted={muted} setMuted={setMuted} />
    ) : null;
  const bar = on && (
    <TalkBar
      barEl={barEl}
      shown={shown}
      active={active}
      p={p}
      phase={phase}
      hear={hear}
      note={note}
      nameOf={nameOf}
      talker={talker}
      model={model}
      models={models}
      device={device}
      takeBack={() => {
        stopSpeaking();
        hold(me);
      }}
      onOpenSettings={onOpenSettings}
      setRetry={setRetry}
      shownTasks={shownTasks}
      openChat={openChat}
      textOnly={textOnly}
      setTextOnly={setTextOnly}
      speaking={speaking}
      busy={busy}
      stopAll={stopAll}
      muted={muted}
      setMuted={setMuted}
      leave={() => toggle(false)}
    />
  );
  // ---- What the island shows, while this one holds the microphone ----
  const pub: Conversation | null =
    on && active
      ? {
          chatId,
          talker: nameOf(talker),
          kind,
          words,
          heard: heardText,
          tasks: shownTasks,
          muted,
          always: p.always,
          replying: speaking || busy,
        }
      : null;
  usePublish(me, pub, { on, chatId, talkerName: nameOf(talker), stopAll, setMuted, end: () => toggle(false) });
  return {
    on,
    by: models.models.find((m) => m.id === talker),
    thinking: { on: p.think, set: (think: boolean) => setTalkPrefs({ think }) },
    leads: on && active,
    toggle,
    button,
    bar,
    turn,
    heard,
    level,
    whole: on,
    mic,
    keys,
    note: (n: string) => setNote(n),
  };
}
