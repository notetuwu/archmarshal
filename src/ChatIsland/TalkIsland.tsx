// The island while the person talks with a chat that's out of sight (conversation mode, voice/Talk.tsx): who they
// talk with and what it's doing, the last thing it said, its tasks, Stop and Mute; the other chats' news counted on it.
import {
  AudioLines,
  Check,
  ChevronDown,
  CircleHelp,
  LoaderCircle,
  Mic,
  MicOff,
  ShieldQuestion,
  Square,
  TriangleAlert,
  Volume2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Conversation } from "../voice/Talk";
import { useSaidLine } from "../voice/pace";
import { NoticeMenu } from "./NoticeMenu";
import { ICON, TONE, type Notice } from "./notices";

/** What the conversation is doing, in a word or two, with its icon. */
const TALK: Record<Conversation["kind"], [typeof Mic, string | null]> = {
  opening: [LoaderCircle, "island.talk.opening"],
  listening: [Mic, "island.talk.listening"],
  hearing: [Mic, "island.talk.hearing"],
  getting: [LoaderCircle, "island.talk.getting"],
  thinking: [LoaderCircle, "island.talk.thinking"],
  speaking: [Volume2, "island.talk.speaking"],
  muted: [MicOff, "island.talk.muted"],
  warn: [TriangleAlert, null],
  push: [AudioLines, "island.talk.push"],
  paused: [AudioLines, "island.talk.paused"],
};
const TASK = { working: LoaderCircle, waiting: ShieldQuestion, error: TriangleAlert, idle: Check };

/** The island while the person talks with a chat that's out of sight. */
export function TalkIsland({
  c,
  line,
  el,
  title,
  onOpen,
  onStop,
  onMute,
  list,
  menu,
  setMenu,
  wrap,
  go,
  names,
  live,
  onDismissAll,
}: {
  c: Conversation;
  line: string;
  el: React.RefObject<HTMLDivElement | null>;
  title: string;
  onOpen: () => void;
  onStop: () => void;
  onMute: () => void;
  list: Notice[];
  menu: boolean;
  setMenu: (f: (m: boolean) => boolean) => void;
  wrap: React.RefObject<HTMLDivElement | null>;
  go: (chatId: string) => void;
  names: (chatId: string) => { title: string; project: string };
  live: React.ReactNode;
  onDismissAll: () => void;
}) {
  const { t } = useTranslation("common");
  const [Icon, stateKey] = TALK[c.kind],
    state = stateKey ? t(stateKey) : "",
    metered = c.kind === "listening" || c.kind === "hearing";
  const said = line ? `“${line}”` : "";
  // (While a real voice speaks, the line shows as it's said, word by word, as the chat draws it: voice/pace.ts.)
  const spoken = useSaidLine();
  const second =
    c.kind === "hearing"
      ? c.heard || "…"
      : c.kind === "warn"
        ? ""
        : c.kind === "speaking"
          ? (spoken ?? line)
          : said || (title ? t("island.talk.inChat", { chat: title }) : "");
  const top = list[0],
    TopIcon = top ? ICON[top.kind] : null;
  return (
    <div className="ci-wrap" ref={wrap}>
      {live}
      <div ref={el} className={`island chat-island talk-island ${c.kind}`}>
        <button type="button" className="island-main" onClick={onOpen} title={t("island.talk.backTip")}>
          <span className="island-icon">
            {metered ? (
              <span className="cp-voice-meter" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </span>
            ) : (
              <Icon className={Icon === LoaderCircle ? "spin" : undefined} />
            )}
          </span>
          <span className="island-text">
            <span>
              <b>{c.talker}</b> {state || c.words}
            </span>
            {second && <small>{second}</small>}
          </span>
        </button>
        {c.tasks.length > 0 && (
          <span className="ti-tasks">
            {c.tasks.map((task) => {
              const T = task.state === "waiting" && /your answer/i.test(task.doing) ? CircleHelp : TASK[task.state];
              const what =
                task.state === "working"
                  ? task.doing
                    ? t("island.task.workingOn", { doing: task.doing })
                    : t("island.task.working")
                  : task.state === "waiting"
                    ? task.doing || t("island.task.waiting")
                    : task.state === "error"
                      ? task.doing
                        ? t("island.task.failedWith", { why: task.doing })
                        : t("island.task.failed")
                      : t("island.task.done");
              return (
                <button
                  key={task.chatId}
                  type="button"
                  className={`ti-task ${task.state}`}
                  title={`${task.title}\n${what}`}
                  onClick={() => go(task.chatId)}
                >
                  <T className={task.state === "working" ? "spin" : undefined} />
                </button>
              );
            })}
          </span>
        )}
        {top && TopIcon && (
          <button
            type="button"
            className={`ci-more ${TONE[top.kind]}${menu ? " on" : ""}`}
            aria-haspopup="menu"
            aria-expanded={menu}
            title={t("island.moreTip", { count: list.length })}
            onClick={() => setMenu((m) => !m)}
          >
            <TopIcon />
            {list.length}
            <ChevronDown />
          </button>
        )}
        {c.replying && (
          <button type="button" className="ci-x" title={t("island.talk.stopTip")} onClick={onStop}>
            <Square />
          </button>
        )}
        {c.always && c.kind !== "warn" && (
          <button
            type="button"
            className={`ci-x${c.muted ? " on" : ""}`}
            aria-pressed={c.muted}
            title={c.muted ? t("island.talk.unmute") : t("island.talk.mute")}
            onClick={onMute}
          >
            {c.muted ? <MicOff /> : <Mic />}
          </button>
        )}
      </div>
      {menu && list.length > 0 && <NoticeMenu list={list} names={names} go={go} onDismissAll={onDismissAll} />}
    </div>
  );
}
