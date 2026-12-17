// Code mode as the chat sees it (ChatView.tsx): the Code switch and the mode button in the message box, the row above
// the text that names the working folder, the line above the box that says what it's doing while an answer is written
// (with its to-do list), and the place the chat sits in while Code is on (CodeSpace: the folder and its files beside it).
//
// This is the hook the chat uses (useStepsMode); its parts are useCodeSwitch (on or off, folder, mode), useLiveSteps
// (the answer being written) and useHostValue (what the steps are told).
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { CodeSpace } from "../CodeSpace";
import { folderName } from "../files";
import { StepsHost } from "../StepsHost";
import { usePhone } from "../../phone/Phone";
import { ON, type Args } from "./mode-shared";
import { ModeMenu } from "./ModeMenu";
import { FolderPick } from "./FolderPick";
import { StepsStatus } from "./StepsStatus";
import { useCodeSwitch } from "./useCodeSwitch";
import { useLiveSteps } from "./useLiveSteps";
import { useHostValue } from "./useHostValue";

export function useStepsMode({
  side,
  picked,
  messages,
  busy,
  chatId,
  text,
  setText,
  box,
  log,
  onOn,
  onStop,
  embed,
  rowEnd,
}: Args) {
  // (On a phone the chat is alone: no room for the folder and its files beside it.)
  const phone = usePhone();
  const { t } = useTranslation("code");
  const sw = useCodeSwitch({ side, picked, chatId, embed, log, box, onOn });
  const { info, folder, allow, setAllowState, locked, setLocked, available, can, on, setFolder, setAllow } = sw;
  const { order, looping, adopt, move, toggle } = sw;
  const { live, activity, todos, waitsOk, question, ask, plan, take, submit, doing, tokS, slow, rate } = useLiveSteps({
    messages,
    busy,
    chatId,
    text,
    setText,
    box,
  });
  const { open, host } = useHostValue({ embed, activity, chatId, on, folder, take, messages, setAllowState });

  const name = folder ? folderName(folder) : "";
  // (A model on another computer behind an OpenAI-compatible server: said why, as Ollama there would do.)
  const cantWhy =
    picked?.place === "network"
      ? t("stepsMode.cantNetwork", { model: picked.name, machine: picked.provider })
      : picked?.name
        ? t("stepsMode.cantModel", { model: picked.name })
        : t("stepsMode.cant");
  const row = on && (
    <div className="steps-row">
      <FolderPick folder={folder} locked={locked} recent={info?.recent || []} onFolder={setFolder} />
      {!can && (
        <span className="steps-row-warn" title={cantWhy}>
          <TriangleAlert /> <span>{t("stepsMode.pickModel")}</span>
        </span>
      )}
      {typeof rowEnd === "function" ? rowEnd(allow === "loop" && !chatId && !!embed?.loopable) : rowEnd}
    </div>
  );

  return {
    /** Code is on for this chat; and whether a message can be sent with it (a folder is picked, the model can). */
    on,
    ready: !on || (!!folder && can),
    folder,
    name,
    row,
    /** Code can be picked for this chat (not in a project, whose chats always work in its folder), and why not now. */
    offered: available && !embed,
    cant: can || on ? "" : cantWhy,
    turn: (to: boolean) => {
      if (to !== on) toggle();
    },
    ask,
    submit,
    locked,
    /** Something waits that the message box answers (a question, a plan): Send is there for it, and what it says. */
    answering: ask.open || !!plan,
    canAnswer: ask.open ? ask.canSend : !!text.trim(),
    answerHint: ask.open ? t("stepsMode.answerPlaceholder") : t("stepsMode.planPlaceholder"),
    /** The mode button of the tools row (only while Code is on). */
    mode: on && <ModeMenu allow={allow} onAllow={setAllow} order={order} fixed={looping} />,
    /** Keep going is picked for the new chat this box starts. */
    loop: on && allow === "loop" && !chatId && !!embed?.loopable,
    /** Above the message box while an answer is written. */
    status:
      on && live ? (
        <StepsStatus
          doing={doing}
          since={live.at}
          todos={todos}
          asking={waitsOk}
          question={!!question}
          tokS={tokS}
          slow={slow}
        />
      ) : null,
    /** Keys of the message box that are code mode's: Shift+Tab goes to the next mode, Esc stops the answer. True: taken. */
    keys: (e: ReactKeyboardEvent) => {
      if (!on || e.nativeEvent.isComposing) return false;
      if (e.key === "Tab" && e.shiftKey) {
        e.preventDefault();
        if (!looping) setAllow(order[(order.indexOf(allow) + 1) % order.length]);
        return true;
      }
      if (e.key === "Escape" && busy) {
        e.preventDefault();
        onStop();
        return true;
      }
      return false;
    },
    /** What `streamChat` is sent as `code`. */
    body: on && folder ? { folder, allow } : undefined,
    /** The chat's mode right now, and a way to set it (not for a chat that keeps going: its mode is fixed). */
    allow,
    setMode: looping ? undefined : setAllow,
    why: !folder ? t("stepsMode.why.folder") : !can ? t("stepsMode.why.model") : "",
    /** The harness said how fast it writes. */
    rate,
    adopt,
    off: () => {
      if (on) {
        localStorage.setItem(ON, "off");
        move(false);
      }
    },
    /** A message went out with Code on: the chat's folder is settled. */
    sent: () => setLocked(true),
    /** The chat in its place: beside the folder and its files while Code is on (on a computer). */
    wrap: (chat: ReactNode, hidden: boolean) => (
      <StepsHost.Provider value={host}>
        {embed || phone ? (
          chat
        ) : on ? (
          <div className="steps-space" hidden={hidden}>
            <CodeSpace folder={folder} onFolder={setFolder} locked={locked} activity={activity} open={open} busy={busy}>
              {chat}
            </CodeSpace>
          </div>
        ) : (
          chat
        )}
      </StepsHost.Provider>
    ),
  };
}
