// What each part of the chat is given: all that the parts made before it (useChat.ts makes them in this order).
import type { useChatState } from "./state";
import type { useArtifacts } from "./useArtifacts";
import type { useChatEffects } from "./useChatEffects";
import type { useFollowEnd } from "./useFollowEnd";
import type { useVoiceTalk } from "./useVoiceTalk";
import type { useModes } from "./useModes";
import type { useAttach } from "./useAttach";
import type { useAnswer } from "./useAnswer";
import type { useSend } from "./useSend";
import type { useSendSaid } from "./useSendSaid";
import type { useActions } from "./useActions";
import type { useJoin } from "./useJoin";
import type { useRing } from "./useRing";

export type C1 = ReturnType<typeof useChatState> & ReturnType<typeof useArtifacts>;
export type C2 = C1 & ReturnType<typeof useChatEffects> & ReturnType<typeof useFollowEnd>;
export type C3 = C2 & ReturnType<typeof useVoiceTalk>;
export type C4 = C3 & ReturnType<typeof useModes> & ReturnType<typeof useAttach>;
export type C5 = C4 & ReturnType<typeof useAnswer>;
export type C6 = C5 & ReturnType<typeof useSend>;
export type C7 = C6 &
  ReturnType<typeof useSendSaid> &
  ReturnType<typeof useActions> &
  ReturnType<typeof useJoin> &
  ReturnType<typeof useRing>;
