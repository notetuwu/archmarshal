// The island for chats: a pill at the top of the window that says when a chat other than the one in view has finished,
// waits for an OK or an answer, or failed; and, when chosen in Settings, a notification on the desktop while the window
// isn't in front. Drawn from what the page already hears of every chat (projects/runs.ts, Keep going's loops counted
// in, loop/loop.ts); a click shows the chat.
//
// The conversation (conversation mode, voice/Talk.tsx) has the island while its chat is out of sight: who the person
// talks with and what it's doing (listening with its level, hearing them with their words, thinking, speaking with the
// sentence being said), the last thing it said, its tasks, Stop and Mute; a click goes back to its chat. Meanwhile the
// other chats' notices aren't a second pill beside it: they're counted on it ("+2", the same menu of them all), and the
// conversation's own tasks aren't notices at all (it says their news, and lists them).
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, X } from "lucide-react";
import type { ChatSummary } from "../../shared/types";
import { NoticeMenu } from "./NoticeMenu";
import { FINISHED_MS, ICON, TONE, sentence, wordsOf, type Notice } from "./notices";
import { EndedIsland } from "./EndedIsland";
import { TalkIsland } from "./TalkIsland";
import { useNotices } from "./useNotices";
import { useTalkOut } from "./useTalkOut";

export function ChatIsland({ chats }: { chats: ChatSummary[] }) {
  const { t } = useTranslation("common");
  const { names, now, notices, setNotices, list, top, drop } = useNotices(chats);
  const go = (chatId: string) => {
    setMenu(false);
    drop(chatId);
    now.current.openChat(chatId);
  };

  // "Finished" goes by itself after some seconds, not while the pointer is on the island or its menu is open (and
  // not at once after the pointer leaves).
  const [menu, setMenu] = useState(false),
    [held, setHeld] = useState(false),
    left = useRef(0);
  useEffect(() => {
    if (held || menu) return;
    const t = Date.now(),
      timers = list
        .filter((n) => n.kind === "done")
        .map((n) =>
          window.setTimeout(() => drop(n.chatId, n.at), Math.max(n.at + FINISHED_MS, left.current + 3000) - t),
        );
    return () => timers.forEach(clearTimeout);
  }, [notices, held, menu]); // eslint-disable-line react-hooks/exhaustive-deps

  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !wrap.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close, true);
    document.addEventListener("keydown", close, true);
    return () => {
      document.removeEventListener("mousedown", close, true);
      document.removeEventListener("keydown", close, true);
    };
  }, [menu]);
  useEffect(() => {
    if (!list.length) setMenu(false);
  }, [list.length]);

  // The last one, kept a moment as it eases out.
  const [gone, setGone] = useState<Notice | null>(null),
    last = useRef<Notice | null>(null);
  useEffect(() => {
    if (top) {
      last.current = top;
      setGone(null);
      return;
    }
    if (!last.current) return;
    setGone(last.current);
    last.current = null;
    const t = window.setTimeout(() => setGone(null), 220);
    return () => window.clearTimeout(t);
  }, [top]);

  // Said to a screen reader as it comes, politely.
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (top) {
      const who = now.current.names(top.chatId);
      setSaid(
        who.project
          ? t("island.saidIn", { chat: who.title, project: who.project, state: wordsOf(top).line })
          : t("island.said", { chat: who.title, state: wordsOf(top).line }),
      );
    }
  }, [top?.chatId, top?.at]); // eslint-disable-line react-hooks/exhaustive-deps

  const { conv, c, out, talkEl } = useTalkOut();
  const live = (
    <span className="ci-said" role="status" aria-live="polite">
      {said}
    </span>
  );
  if (c && out)
    return (
      <TalkIsland
        c={c}
        line={conv.line}
        el={talkEl}
        onOpen={() => c.chatId && now.current.openChat(c.chatId)}
        onStop={conv.stop}
        onMute={conv.mute}
        title={c.chatId ? now.current.names(c.chatId).title : ""}
        list={list}
        menu={menu}
        setMenu={setMenu}
        wrap={wrap}
        go={go}
        names={names}
        live={live}
        onDismissAll={() => {
          setMenu(false);
          setNotices({});
        }}
      />
    );
  if (!c && conv.ended && !top) return <EndedIsland live={live} text={conv.ended.text} onSeen={conv.seen} />;

  const shown = top || gone;
  if (!shown) return live;
  const who = names(shown.chatId),
    { words, more } = wordsOf(shown),
    Icon = ICON[shown.kind],
    others = list.length - 1,
    // (Its project, and the command or file it asks about, or why it failed.)
    under = [who.project, more].filter(Boolean).join(" · ");
  return (
    <div
      className="ci-wrap"
      ref={wrap}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => {
        left.current = Date.now();
        setHeld(false);
      }}
    >
      {live}
      <div className={`island chat-island ${TONE[shown.kind]}${top ? "" : " leaving"}`}>
        <button
          type="button"
          className="island-main"
          tabIndex={top ? 0 : -1}
          onClick={() => go(shown.chatId)}
          title={`${who.project ? t("island.showInTip", { chat: who.title, project: who.project }) : t("island.showTip", { chat: who.title })}${more ? `\n${sentence(shown)}` : ""}`}
        >
          <span className="island-icon">
            <Icon />
          </span>
          <span className="island-text">
            <span>
              <b>{who.title}</b> {words}
            </span>
            {under && <small>{under}</small>}
          </span>
        </button>
        {others > 0 && (
          <button
            type="button"
            className={`ci-more${menu ? " on" : ""}`}
            aria-haspopup="menu"
            aria-expanded={menu}
            title={t("island.moreTip", { count: others })}
            onClick={() => setMenu((m) => !m)}
          >
            +{others}
            <ChevronDown />
          </button>
        )}
        <button
          type="button"
          className="ci-x"
          title={t("actions.dismiss")}
          onClick={() => {
            setMenu(false);
            drop(shown.chatId);
          }}
        >
          <X />
        </button>
      </div>
      {menu && (
        <NoticeMenu
          list={list}
          names={names}
          go={go}
          onDismissAll={() => {
            setMenu(false);
            setNotices({});
          }}
        />
      )}
    </div>
  );
}
