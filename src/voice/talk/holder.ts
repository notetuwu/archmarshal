// Who holds the microphone: one conversation (a view of a chat) at a time listens and speaks, in this page and across
// its tabs; turning it on in a second chat pauses the first.
import { useEffect, useSyncExternalStore } from "react";
import { changed, onIn } from "./store";

/** The one conversation (a view of a chat) that listens and speaks; null: none. */
let holder: symbol | null = null;
const holders = new Set<() => void>();
/** Every view in conversation mode, and its chat (a chat shown twice hands over to its other view when one goes). */
export const views = new Map<symbol, string | null>();
const tab = Math.random().toString(36).slice(2);
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("archmarshal-talk") : null;
export function hold(me: symbol | null, tell = true) {
  if (holder === me) return;
  holder = me;
  for (const f of holders) f();
  // (Another tab's conversation lets go.)
  if (me && tell) channel?.postMessage({ claim: tab });
}
if (channel)
  channel.onmessage = (e) => {
    if (e.data?.claim && e.data.claim !== tab) hold(null, false);
  };
export const useHolder = () =>
  useSyncExternalStore(
    (f) => {
      holders.add(f);
      return () => {
        holders.delete(f);
      };
    },
    () => holder,
  );
/** The view that holds the microphone now (null: none). */
export const holderNow = () => holder;

/** While it's on, this view is one of the chat's; shown last, it takes the microphone from another view of the same
 *  chat. */
export function useHoldWhileOn(on: boolean, chatId: string | null, me: symbol) {
  useEffect(() => {
    if (!on) return;
    if (chatId && !onIn.has(chatId)) {
      onIn.add(chatId);
      changed();
    }
    views.set(me, chatId);
    if (!holder || (chatId && views.get(holder) === chatId)) hold(me);
    return () => {
      views.delete(me);
      if (holder === me) {
        const other = [...views].find(([, c]) => c === chatId)?.[0];
        hold(other || null, false);
      }
    };
  }, [on, chatId, me]);
}
