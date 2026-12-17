// The main chat's place in the frame: which chat it shows (a new `key` starts the view afresh), and a chat in
// conversation mode kept loaded out of sight while another takes its place.
import { useEffect, useRef, useState } from "react";
import { talkingChats, useTalking } from "../voice/Talk";

export function useChatSlot() {
  // The chat view starts afresh when another chat is opened, but not when a new chat gets its id part way through
  // its first answer.
  const [chatKey, setChatKey] = useState(0);
  // The chat stays loaded behind the other views (an answer still being written goes on), so its id is kept on its own.
  const [chatId, setChatId] = useState<string | null>(null);
  // A chat in conversation mode (voice/Talk.tsx) isn't dropped when another chat or a new one takes its place: it stays
  // loaded, hidden, and the conversation goes on from there, shown in the island (ChatIsland.tsx); going back to it
  // shows it as it is. It's let go when the conversation ends. (A project with such a chat is kept the same way.)
  const [parked, setParked] = useState<{ key: number; id: string } | null>(null);
  const keys = useRef(0);
  const talking = useTalking();
  /** The main chat view shows `id` (null: a new chat), keeping a chat in conversation mode loaded. */
  const showChat = (id: string | null) => {
    const keep = chatId && talkingChats().has(chatId) ? { key: chatKey, id: chatId } : null;
    if (id && parked?.id === id) {
      setParked(keep);
      setChatKey(parked.key);
      setChatId(id);
      return;
    }
    if (keep) setParked(keep);
    setChatKey(++keys.current);
    setChatId(id);
  };
  /** The main chat view starts afresh, on a new chat. */
  const freshChat = () => {
    setChatKey(++keys.current);
    setChatId(null);
  };
  // (The conversation ended: what was kept for it is let go.)
  useEffect(() => {
    if (parked && !talking.has(parked.id)) setParked(null);
  }); // (every render: `talking` is the same set, changed in place)
  return { chatKey, chatId, setChatId, parked, setParked, showChat, freshChat, talking };
}
