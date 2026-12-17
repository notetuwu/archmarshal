// The chat: the conversation, and the message box under it (or, in a new chat, in the middle of the page). All it
// holds and does is made by useChat.ts; these are its four looks.
import type { Props } from "./types";
import { useChat } from "./useChat";
import { ChatLog } from "./ChatLog";
import { ChatWaiting, SideEmpty, Welcome } from "./Welcome";

export function ChatView(props: Props) {
  const c = useChat(props);
  const { messages, side, chatId, loaded, code, hidden } = c;
  if (!messages.length && side) return <SideEmpty c={c} side={side} />;
  if (chatId && !loaded) return code.wrap(<ChatWaiting c={c} />, hidden);
  if (!messages.length) return code.wrap(<Welcome c={c} />, hidden);
  return code.wrap(<ChatLog c={c} />, hidden);
}
