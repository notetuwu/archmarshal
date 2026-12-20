// The conversation: the messages (theirs, the loop's round marks, the answers), the question that waits at its end,
// the foot with the message box, and the artifact panel beside it.
import "./chatlog.css";
import { useTranslation } from "react-i18next";
import { VolumeX } from "lucide-react";
import { FilePanel } from "../artifacts";
import { HelperMapHost } from "../code/Helpers";
import { zipNameOf } from "./helpers";
import { Composer } from "./Composer";
import { MessageRow } from "./MessageRow";
import type { ChatCtx } from "./useChat";
import { useRowHost } from "./useRowHost";

export function ChatLog({ c }: { c: ChatCtx }) {
  const { t } = useTranslation("chat");
  const { side, art, code, hidden, id, helperMap, quietChat, loop, loud, toggleLoud, log, stick, messages } = c;
  const { canRetry, canEdit, editing, apps, arts, hush, canFork, forking, readKey, toEnd, queued, notice, talk } = c;
  const { setArtPanel, artFile, project, artShow, openFile, sawPage, closeArt, title } = c;
  const { acts, host } = useRowHost(c);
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
              // (What the log itself does — jumping to the end as an answer grows — doesn't count as their scrolling.)
              const self = Number(el.dataset.archSelf);
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60 || el.scrollTop === self;
              el.dataset.archSelf = "";
            }}
          >
            <div className="chat-col">
              {messages.map((m, i) => (
                <MessageRow
                  key={i}
                  m={m}
                  at={i}
                  acts={acts}
                  retry={m.role === "user" && canRetry(i)}
                  edit={m.role === "user" && canEdit(i)}
                  editing={editing === i}
                  coding={code.on}
                  fork={m.role === "assistant" && canFork(i)}
                  forking={forking}
                  apps={apps}
                  arts={arts}
                  host={host}
                  quiet={hush}
                  readKey={readKey}
                  onGrow={toEnd}
                />
              ))}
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
