// Conversation mode: talking with a chat while it has the work done in the background. A switch in the message box
// (`AudioLines`, beside the microphone) or "Talk with this chat" in the palette turns it on for the chat. Then:
//   - "Listen all the time" (Settings → Conversation mode, on by default): the microphone stays open (listen/). It
//     hears when the person starts and stops talking, and what they said is sent when they've paused: sooner after a
//     whole sentence, later after a fragment or a trailing "and". More said before the answer has begun goes into the
//     same message (the turn is stopped and the message said again, longer). Off: push to talk, as for dictation
//     (click the microphone, or hold Ctrl+Space).
//   - The reply is the chat's answer as always, spoken sentence by sentence as it's written (talkSpeech.ts), and drawn
//     in step with the voice (pace/): its words show as they're said. A sentence written before a tool is said once.
//     Talking over it holds it at once, and once
//     the recogniser has words that aren't the reply's own, stops it, and stops the reply being written (the
//     conversation's turn only: its tasks go on). A cough or a knock only holds it for a moment. "Don't listen while it
//     speaks" is for open speakers that the echo canceller can't keep out: then it's stopped by Stop or Ctrl+Space.
//   - The chat's turns are answered by the conversation model (Settings; the chat's own by default), told to speak
//     briefly and to hand the work to background tasks run by the chat's model (server/talk/).
//   - When a task finishes, fails, asks something or wants an OK, the conversation is told at a quiet moment (not
//     while the person talks, nor while a reply is written or spoken), and says so.
// One conversation at a time holds the microphone and speaks (in this page, and across the page's tabs): turning it
// on in a second chat pauses the first, whose bar offers to take it back.
// A quiet bar over the message box says what it's doing, lists the tasks, has Stop, Mute and Leave.
// Out of sight the conversation goes on: the person goes to an app, Mail, a project or another chat, and it keeps
// listening, sending and speaking from where it is (its chat stays loaded behind the other views, App.tsx), shown in the
// island at the top (ChatIsland.tsx, from `useConversation`). It takes them places from there too (go_to, an app's
// tool that shows its page). When its chat can't stay (deleted, its tab closed), it ends, and the island says so.
//
// This file is the entry; the parts are in talk/: prefs.ts (what the person chose), presets.ts and ownManners.ts (the
// manners), TalkSettings.tsx, MannerSettings.tsx and MannerPick.tsx (Settings), holder.ts (who holds the
// microphone), store.ts, saying.ts and conversation.ts (the conversation as the page sees it), useTalk.tsx (the mode
// in a chat) with its hooks and the bar (TalkBar.tsx).
export {
  KEEPS,
  WAITS,
  mannerName,
  ownInUse,
  setTalkPrefs,
  talkPrefs,
  useTalkPrefs,
  type OwnManner,
  type TalkPrefs,
  type Wait,
} from "./talk/prefs";
export { changeOwnManner, deleteOwnManner, newOwnManner, pickManner, setOwnWords } from "./talk/ownManners";
export { TalkSettings } from "./talk/TalkSettings";
export { onTalkLevel } from "./talk/store";
export { whenSaid } from "./talk/saying";
export { conversationNow, talkingChats, useConversation, useTalking } from "./talk/conversation";
export type { Conversation, News } from "./talk/types";
export { useTalk } from "./talk/useTalk";
import "../code/css/inlineai.css";
