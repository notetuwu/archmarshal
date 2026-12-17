// The conversation as the rest of the page reads it: the chats in conversation mode (App.tsx keeps them loaded), and
// the one that holds the microphone as the island shows it (ChatIsland.tsx).
import { lastSaid, saying } from "./saying";
import { acts, changed, island, onIn, useVersion } from "./store";

/** The chats in conversation mode (App.tsx keeps them loaded when another view takes their place). */
export function useTalking(): ReadonlySet<string> {
  useVersion();
  return onIn;
}
export const talkingChats = (): ReadonlySet<string> => onIn;
/** The conversation that holds the microphone, as the island shows it (null: none). */
export const conversationNow = () => island.shown;
/** The conversation that holds the microphone, the line being said (or the last one said), how one ended, and the
 *  island's buttons. */
export function useConversation() {
  useVersion();
  const now = island.shown;
  return {
    now,
    line: saying[0]?.text || lastSaid.text,
    ended: island.ended,
    stop: () => acts.stop(),
    mute: () => acts.mute(),
    seen: () => {
      if (island.ended) {
        island.ended = null;
        changed();
      }
    },
  };
}
