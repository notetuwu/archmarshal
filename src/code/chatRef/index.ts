// The file or the lines open in the editor, as a reference that goes along with a chat's next message, as Claude
// Code's editor integration has it. While a file is open beside a chat, the message box shows a quiet chip for it
// (the file's name, and the lines when some are selected: "chat.ts:120-134"), which follows the editor and can be
// switched off with a click. "Add the file or the selection to the chat" (Alt+K, the palette, the text's menu, the
// file tree's menu, or a file dragged from the tree onto the box) adds a fixed chip instead, to the chat in front.
//
// The two sides find each other through the page, not through React: a code view (CodeSpace.tsx) says here what it
// shows (`useRefSource`), keyed by its element; a chat (ChatView.tsx, `useChatRefs`) looks for the code view its
// message box sits in. So a project's chats, which are drawn elsewhere and moved into their tiles, find it too; the
// small side chat in Mail sits in none and shows nothing.
//
// What the model gets (appended to the message, after any attached files):
//   in code mode, a line the harness passes on as it is, naming the file the way Claude Code does, so the model reads
//   it itself:   [Reference: @server/chat/#L120-134 (selected in the editor; read those lines in the file)]
//   in an ordinary chat, the lines' text in a fenced block under the same kind of line:
//                [Reference: server/chat/#L120-134 (its text is below)]
//                ```ts
//                …
//                ```
// The sent message shows each as a chip again (`splitRefs`, `SentRefs`); a click opens the file at those lines.
// A file kept from the model (the project's patterns) is never offered or sent.
import "../css/chatref.css";

export type { Ref, SentRef } from "./refs";
export { refBlock, refLabel, splitRefs } from "./refs";
export { useRefSource } from "./useRefSource";
export { useChatRefs } from "./useChatRefs";
export { SentRefs } from "./SentRefs";
