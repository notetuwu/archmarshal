// All of the chat's state and what it does, made part by part in order: each part is given what the ones before it
// made (one object, `c`, that grows), and what it needs from a later part is in `late` (late.ts).
import type { Late } from "./late";
import type { Props } from "./types";
import { useChatState } from "./state";
import { useArtifacts } from "./useArtifacts";
import { useChatEffects } from "./useChatEffects";
import { useFollowEnd } from "./useFollowEnd";
import { useVoiceTalk } from "./useVoiceTalk";
import { useModes } from "./useModes";
import { useAttach } from "./useAttach";
import { useAnswer } from "./useAnswer";
import { useSend } from "./useSend";
import { useSendSaid } from "./useSendSaid";
import { useActions } from "./useActions";
import { useJoin } from "./useJoin";
import { useRing } from "./useRing";
import { useBox } from "./useBox";

export function useChat(props: Props) {
  const late = {} as Late;
  const state = useChatState(props);
  const c1 = Object.assign(state, useArtifacts(state.side, state.messages));
  const c2 = Object.assign(c1, useChatEffects(c1, late), useFollowEnd(c1));
  const c3 = Object.assign(c2, useVoiceTalk(c2, late));
  const c4a = Object.assign(c3, useModes(c3, late));
  const c4 = Object.assign(c4a, useAttach(c4a));
  const c5 = Object.assign(c4, useAnswer(c4, late));
  const c6a = Object.assign(c5, useSend(c5, late));
  const c6 = Object.assign(c6a, useSendSaid(c6a));
  const c7a = Object.assign(c6, useActions(c6, late));
  const c7b = Object.assign(c7a, useJoin(c7a, late));
  const c7 = Object.assign(c7b, useRing(c7b));
  return Object.assign(c7, useBox(c7, late));
}

/** What the chat's views are given (Composer, ChatLog and the rest): everything useChat made. */
export type ChatCtx = ReturnType<typeof useChat>;
