// The conversation: the messages (theirs, the loop's round marks, the answers), the question that waits at its end,
// the foot with the message box, and the artifact panel beside it.
import { useTranslation } from "react-i18next";
import { VolumeX } from "lucide-react";
import { FilePanel } from "../artifacts";
import { HelperMapHost } from "../code/Helpers";
import { roundTitle } from "../loop/loop";
import { RoundMark } from "../loop/LoopParts";
import { zipNameOf } from "./helpers";
import { Answer } from "./Answer";
import { Asked } from "./Asked";
import { Composer } from "./Composer";
import type { ChatCtx } from "./useChat";

export function ChatLog({ c }: { c: ChatCtx }) {
  const { t } = useTranslation("chat");
  const { side, art, code, hidden, id, helperMap, quietChat, loop, loud, toggleLoud, log, stick, messages } = c;
  const { canRetry, retry, canEdit, editing, setEditing, resend, apps, arts, hush, model, onOpenApp } = c;
  const { onAppChanged, pick, send, canFork, forking, forkAt, readKey, toEnd, queued, notice, talk } = c;
  const { setArtPanel, artFile, project, artShow, openFile, sawPage, closeArt, title } = c;
  return (
    <div
      className={`chat${side ? " side" : ""}${art ? " with-art" : ""}${code.on ? " coding" : ""}`}
      hidden={hidden}
      data-chat={id.current || undefined}
    >
      <div className="chat-main">
        <HelperMapHost.Provider value={helperMap}>
          {quietChat && !loop && (
            <button
              type="button"
              className={`icon-btn quiet-mark${loud ? "" : " on"}`}
              aria-pressed={!loud}
              title={loud ? t("quiet.hideTip") : t("quiet.showTip")}
              onClick={toggleLoud}
            >
              <VolumeX />
            </button>
          )}
          <div
            className="chat-log"
            ref={log}
            onScroll={(e) => {
              const el = e.currentTarget;
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
            }}
          >
            <div className="chat-col">
              {messages.map((m, i) =>
                m.role === "user" ? (
                  roundTitle(m.from) ? (
                    <RoundMark key={i} m={m} />
                  ) : (
                    <Asked
                      key={i}
                      m={m}
                      retry={canRetry(i) ? () => retry(i) : undefined}
                      edit={
                        canEdit(i)
                          ? {
                              on: editing === i,
                              coding: code.on,
                              start: () => setEditing(i),
                              cancel: () => setEditing(null),
                              send: (said) => resend(i, said),
                            }
                          : undefined
                      }
                    />
                  )
                ) : (
                  <Answer
                    key={i}
                    at={i}
                    m={m}
                    apps={apps}
                    arts={arts}
                    quiet={hush}
                    host={
                      id.current
                        ? {
                            chatId: id.current,
                            model,
                            onOpenApp,
                            onAppChanged,
                            onFocus: pick,
                            onSay: (t) => send(t, []),
                          }
                        : null
                    }
                    fork={canFork(i) ? { busy: forking, go: () => void forkAt(i) } : undefined}
                    readKey={`${readKey}:${i}`}
                    onGrow={toEnd}
                  />
                ),
              )}
              {/* A question that waits for an answer is part of the conversation, at its end: the chat scrolls to it. */}
              {code.ask.dock}
            </div>
          </div>
          <div className="chat-foot">
            {code.status}
            {queued}
            {notice}
            {talk.bar}
            <Composer c={c} />
          </div>
        </HelperMapHost.Provider>
      </div>
      {art && (
        <aside className="art-panel" ref={setArtPanel}>
          {artFile && (
            <FilePanel
              file={artFile}
              files={project.files}
              show={artShow}
              onFile={openFile}
              onPreviewed={sawPage}
              onClose={closeArt}
              zipName={zipNameOf(title.current)}
            />
          )}
        </aside>
      )}
    </div>
  );
}
