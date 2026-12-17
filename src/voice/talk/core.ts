// The refs one conversation's parts share (TalkCore): the answer being followed, what was said and held, what was
// sent, the listener, and what the hook knows now (`now`, set on every render). Made once per view by useTalkRefs.
import { useRef, type MutableRefObject } from "react";
import type { Listener } from "../listen";
import type { Pace } from "../pace";
import type { TalkProps, VoiceLike } from "./types";

/** The answer being followed: where it is, how many of its pieces were handed to the voice (pace.ts), its sentences
 *  said, all of it as said (to know the reply's own words when they come back through the microphone), whether it
 *  was stopped, and how it's drawn (null: not paced, there's no real voice). */
export interface Follow {
  at: number;
  n: number;
  lines: Set<string>;
  all: string;
  hushed: boolean;
  pace: Pace | null;
}

/** What the hook knows now, for what runs later (a timer, the listener's hooks). */
export interface Now {
  on: boolean;
  busy: boolean;
  voice: VoiceLike;
  speaking: boolean;
  chatId: string | null;
  send: TalkProps["send"];
  redo: TalkProps["redo"];
  stopReply: () => void;
  messages: TalkProps["messages"];
  active: boolean;
  deaf: boolean;
}

/** A message the person sent by talking: where it is and what it says. */
type Sent = { at: number; text: string } | null;

export interface TalkCore {
  /** This view, as the holder of the microphone knows it. */
  me: symbol;
  now: MutableRefObject<Now>;
  /** When the voice last stopped speaking. */
  spokeAt: MutableRefObject<number>;
  /** The answers from this one on are spoken (those before the mode was on aren't). */
  from: MutableRefObject<number>;
  follow: MutableRefObject<Follow | null>;
  /** Said recently (this reply and the one before), for telling an echo from the person. */
  recentSaid: MutableRefObject<string>;
  /** It holds what it says because someone may be starting to talk. */
  paused: MutableRefObject<boolean>;
  holdTimer: MutableRefObject<number>;
  /** Things being said that aren't text yet, and what was said just before one of them began (it goes with it). */
  under: MutableRefObject<number>;
  carry: MutableRefObject<string>;
  /** The person's last message sent by talking: where it is and what it says (more said before the answer begins
   *  goes into it). */
  lastSent: MutableRefObject<Sent>;
  /** It'll be said again with what's being said now. */
  merge: MutableRefObject<Sent>;
  lis: MutableRefObject<Listener | null>;
  /** What each task was doing when last looked at (null: not looked at since the mode came on). */
  seen: MutableRefObject<Map<string, string> | null>;
  /** Something to say in the bar (a recording that heard nothing, say). */
  setNote: (note: string) => void;
}

/** The refs of TalkCore that the hook doesn't make itself (`now` is set on every render, before anything reads it). */
export function useTalkRefs() {
  return {
    now: useRef<Now>(null as unknown as Now),
    follow: useRef<Follow | null>(null),
    recentSaid: useRef(""),
    paused: useRef(false),
    holdTimer: useRef(0),
    under: useRef(0),
    carry: useRef(""),
    lastSent: useRef<Sent>(null),
    merge: useRef<Sent>(null),
    lis: useRef<Listener | null>(null),
    seen: useRef<Map<string, string> | null>(null),
  };
}
