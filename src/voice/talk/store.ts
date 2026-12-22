// The conversation as the rest of the page sees it, the state every part of conversation mode shares: the chats it's
// on in, what the island shows and how one ended, the island's buttons, the microphone's level, and who's told of a
// change.
import { useSyncExternalStore } from "react";
import type { Conversation } from "./types";

/** The chats it's on in, for this page: a chat shown again (in a project's tile, after the Overview made it; back from
 *  another view) is still in it. */
export const onIn = new Set<string>();
/** What the island shows (`shown`, by the view `shownBy`), and how it ended when it couldn't go on (its chat was
 *  closed): said in the island for a while. */
export const island: {
  shown: Conversation | null;
  shownBy: symbol | null;
  ended: { text: string; at: number } | null;
} = { shown: null, shownBy: null, ended: null };
let version = 0;
const fans = new Set<() => void>();
export const changed = () => {
  version++;
  for (const f of fans) f();
};
export const useVersion = () =>
  useSyncExternalStore(
    (f) => {
      fans.add(f);
      return () => {
        fans.delete(f);
      };
    },
    () => version,
  );
/** What the holder does when the island's buttons are pressed. */
export const acts = { stop: () => {}, mute: () => {}, end: () => {} };
// (The island over the screen, while Archmarshal isn't in front, presses the same buttons: its presses come with the
// activity events, src/Activity.tsx.)
if (typeof window !== "undefined")
  window.addEventListener("overlay-act", (e) => {
    const act = (e as CustomEvent<string>).detail;
    if (act === "stop" || act === "mute" || act === "end") acts[act]();
  });
/** The microphone's level, for the island's meter. */
export const levelFans = new Set<(v: number) => void>();
export const onTalkLevel = (f: (v: number) => void) => {
  levelFans.add(f);
  return () => {
    levelFans.delete(f);
  };
};
