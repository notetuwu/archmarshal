// The email being written in Mail: which draft the compose window opened with, the window as the chat's mail tools
// reach it, the command waiting for it to open, that it changed, and a chat asking whether to send it.
import { useRef, useState } from "react";
import type { ComposeHandle, Draft } from "../compose";

export function useWriting() {
  const [writing, setWriting] = useState<{ draft: Draft; n: number } | null>(null);
  /** The compose window, as the chat's mail tools reach it; the command waiting for it to open; that it changed. */
  const composeRef = useRef<ComposeHandle | null>(null),
    opening = useRef(0);
  const [composeTick, setComposeTick] = useState(0);
  /** A chat asking the person whether to send the email being written (its card's Allow and Deny). */
  const [asking, setAsking] = useState<{ text: string; chat: string } | null>(null);
  const compose = (draft: Draft) => setWriting((was) => ({ draft, n: (was?.n || 0) + 1 }));
  return { writing, setWriting, compose, composeRef, opening, composeTick, setComposeTick, asking, setAsking };
}

export type Writing = ReturnType<typeof useWriting>;
