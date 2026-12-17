// Conversation mode draws a reply in step with the voice (Talk.tsx speaks it, ChatView.tsx draws it): a sentence shows
// when the voice starts saying it, word by word over the time its sound lasts, and what isn't said yet isn't drawn. A
// part the voice says nothing for (a table, a step of the trail, a sentence said already) shows when its place in the
// speech is reached; a code block shows whole as "A code block" starts. Stopped, cut off or left, the rest shows at once.
// Only what is drawn is paced: the stored message is whole from the start, so a reload or another window shows it all.
//
// The time is the AudioContext's own (speak.ts), so a voice held while someone may be starting to talk holds the words
// too. Without a real voice (the stand-in of talkSpeech.ts) nothing is paced.
//
// The parts: pieces.ts (a reply in pieces), said.ts (how far the voice is), Pace.ts (one reply being said), store.ts
// (what is paced now), draw.ts (what shows), hooks.ts (the React side).
export { mdPieces, segsOf, type Seg } from "./pieces";
export type { Timing } from "./said";
export { Pace } from "./Pace";
export { cutAt, drawn } from "./draw";
export { usePaced, useSaidLine } from "./hooks";
