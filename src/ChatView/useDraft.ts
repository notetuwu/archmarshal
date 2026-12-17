// What's typed in the message box and not sent: kept in the browser by chat, so it's there again on coming back.
import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { draftOf, keepDraft } from "./helpers";
import type { Props } from "./types";

export function useDraft(
  chatId: string | null,
  inProject: Props["project"],
  side: Props["side"],
  id: MutableRefObject<string | null>,
) {
  // What's typed and not sent stays with the chat (kept in the browser): going to another chat or place and back finds
  // it as it was, so a prompt can be carried between chats. A new chat keeps its own, the main one apart from a side
  // chat's and a project's.
  // (Once a new chat is made by its first message, what's typed after is that chat's.)
  const newKey = `chat-draft:${inProject ? `new-${inProject.id}` : side ? "new-side" : "new"}`;
  const keyNow = () => (id.current ? `chat-draft:${id.current}` : newKey);
  const [text, setText] = useState(() => inProject?.text || draftOf(chatId ? `chat-draft:${chatId}` : newKey));
  const textNow = useRef(text);
  textNow.current = text;
  const keptAt = useRef("");
  const keep = () => {
    const key = keyNow();
    if (keptAt.current && keptAt.current !== key) keepDraft(keptAt.current, "");
    keptAt.current = key;
    keepDraft(key, textNow.current);
  };
  useEffect(() => {
    const t = window.setTimeout(keep, 300);
    return () => window.clearTimeout(t);
  }, [text]);
  useEffect(() => () => keep(), []);
  return { text, setText, textNow };
}
