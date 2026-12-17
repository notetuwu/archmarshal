// The tasks a conversation started, in its bar: each with what it's doing, and a click opens its chat.
import { Check, CircleHelp, LoaderCircle, ShieldQuestion, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Task } from "./types";

export function TalkTasks({ tasks, openChat }: { tasks: Task[]; openChat: (chatId: string) => void }) {
  const { t: tr } = useTranslation("voice");
  return (
    <span className="talk-tasks">
      {tasks.map((t) => {
        const T =
          t.state === "working"
            ? LoaderCircle
            : t.state === "waiting"
              ? /your answer/i.test(t.doing)
                ? CircleHelp
                : ShieldQuestion
              : t.state === "error"
                ? TriangleAlert
                : Check;
        const o = { title: t.title, doing: t.doing, error: t.doing };
        const state =
          t.state === "working"
            ? t.doing
              ? tr("talk.task.workingOn", o)
              : tr("talk.task.working", o)
            : t.state === "waiting"
              ? t.doing
                ? tr("talk.task.waitingOn", o)
                : tr("talk.task.waiting", o)
              : t.state === "error"
                ? tr("talk.task.failed", o)
                : tr("talk.task.done", o);
        return (
          <button
            key={t.chatId}
            type="button"
            className={`talk-task ${t.state}`}
            title={state}
            onClick={() => openChat(t.chatId)}
          >
            <T className={t.state === "working" ? "spin" : undefined} /> <span>{t.title}</span>
          </button>
        );
      })}
    </span>
  );
}
