// What the person might write next: after an answer the chat's model is asked for it (POST /api/suggest), and the
// message box shows it in the placeholder's faded letters; Tab puts it in the box to send or change. Gone as soon as
// something is typed or sent. Switched off in Settings → Chat (kept in this browser).
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { post } from "./api";

const KEY = "portal-suggest";
export const suggestOn = () => {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
};
export const setSuggestOn = (on: boolean) => {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* storage blocked */
  }
};

interface Args {
  /** Not here: the small chat beside something, a chat that keeps going, a box that is answering a question. */
  can: boolean;
  busy: boolean;
  text: string;
  setText: (t: string) => void;
  model: string;
  /** The chat's id, once it has one. */ chatId: RefObject<string | null>;
  /** The last message is an answer that came through whole. */ answered: boolean;
  box: RefObject<HTMLTextAreaElement | null>;
}

export function useSuggest({ can, busy, text, setText, model, chatId, answered, box }: Args) {
  const [next, setNext] = useState("");
  const was = useRef(busy),
    asking = useRef<AbortController | null>(null),
    now = useRef({ can, text, model, answered });
  now.current = { can, text, model, answered };
  // An answer just ended (not: a saved chat was opened): asked once, a moment later, when nothing is typed meanwhile.
  useEffect(() => {
    const ended = was.current && !busy;
    was.current = busy;
    asking.current?.abort();
    asking.current = null;
    if (busy) {
      setNext("");
      return;
    }
    if (!ended || !suggestOn()) return;
    const mine = (asking.current = new AbortController());
    const timer = window.setTimeout(() => {
      const n = now.current,
        id = chatId.current;
      if (mine.signal.aborted || !n.can || !n.answered || n.text || !n.model || !id) return;
      post<{ text: string }>("/api/suggest", { chatId: id, model: n.model }).then(
        (r) => {
          if (!mine.signal.aborted && !now.current.text && now.current.can) setNext(String(r.text || "").slice(0, 200));
        },
        () => {},
      );
    }, 250);
    return () => {
      clearTimeout(timer);
      mine.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy]);
  // (Typing means they know what they want: the suggestion doesn't come back when the box is emptied again.)
  useEffect(() => {
    if (text) {
      asking.current?.abort();
      setNext("");
    }
  }, [text]);
  const shown = can && !busy && !text ? next : "";
  return {
    /** The suggestion to show in the empty box ("" for none). */
    text: shown,
    placeholder: shown ? `${shown}    (Tab)` : "",
    /** Tab in the empty box takes the suggestion. True: taken. */
    keys: (e: ReactKeyboardEvent) => {
      if (!shown || e.key !== "Tab" || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.nativeEvent.isComposing)
        return false;
      e.preventDefault();
      setText(shown);
      setNext("");
      requestAnimationFrame(() => {
        const b = box.current;
        if (b) {
          b.focus();
          b.setSelectionRange(b.value.length, b.value.length);
        }
      });
      return true;
    },
  };
}
