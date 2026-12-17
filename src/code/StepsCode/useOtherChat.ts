// The other chat of the project a step of code mode started or sent a message to, to click on.
import { useContext } from "react";
import type { CodeStep } from "../../../shared/code";
import { Projects } from "../../projects/runs";
import { StepsHost } from "../StepsHost";

export function useOtherChat(s: CodeStep) {
  const host = useContext(StepsHost);
  // A step that started another chat of the project, or sent it a message: that chat, to click on.
  // (The step doesn't say which chat by its id yet: it's the chat of this one's project whose title its words name.)
  const projects = useContext(Projects),
    mine = host.chatId ? projects.byChat.get(host.chatId)?.project : undefined;
  return (
    projects.byChat.get((s as { chat?: string }).chat || "") ||
    (mine && /chat_(start|send|read)$/.test(s.tool)
      ? [...projects.byChat.values()]
          .filter((c) => c.project === mine && c.id !== host.chatId && c.title && s.label.includes(c.title))
          .sort((a, b) => b.title.length - a.title.length)[0]
      : undefined)
  );
}
