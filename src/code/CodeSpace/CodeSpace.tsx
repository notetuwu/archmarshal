// Code mode's place: the folder's tree as a second side bar, the open files beside it, and the chat (its children)
// beside those. With no file open the chat has all the room beside the side bar; with files open the editor has it
// and the chat is a panel at the right, or at the left (Settings → Theme → Layout). The files are in groups of tabs that can lie side by side (space.ts,
// EditorGroups.tsx). The tree and the open files keep up with the disk: what the harness changes shows as it happens
// (the changed lines light up), and with follow on, the editor goes where the harness is.
// Its state and doings are put together in core.ts, each part in a hook of its own; what's drawn is here and in the
// parts beside it (the side bar, the rail, the status bar).
import { useTranslation } from "react-i18next";
import { Check, TriangleAlert, X } from "lucide-react";
import { FolderPicker } from "../FolderPicker";
import { EditorGroups } from "../EditorGroups";
import { AskBridge } from "../ext/inlineAsk-bridge";
import type { CodeSpaceProps } from "./common";
import { useCore } from "./core";
import { NoFile } from "./NoFile";
import { Rail } from "./Rail";
import { SideBar } from "./SideBar";
import { StatusBar } from "./StatusBar";
import "./styles";

export function CodeSpace(props: CodeSpaceProps) {
  const { t } = useTranslation("code");
  const c = useCore(props);
  const {
    rootEl,
    editing,
    railed,
    sliding,
    narrow,
    peek,
    setPeek,
    busy,
    sideW,
    chatShown,
    chatLeft,
    folder,
    drag,
    resetW,
    ctx,
    children,
    note,
    setNote,
    picking,
    setPicking,
    info,
    onFolder,
    inside,
    tabs,
  } = c;
  /** Only the code shows: the page's head stands over it. */
  const codeOnly = inside?.shows === "code";
  return (
    <div
      ref={rootEl}
      className={`cs${editing ? " editing" : ""}${railed ? " railed" : ""}${sliding ? " sliding" : ""}${narrow && peek ? " peek" : ""}${busy ? " busy" : ""}${inside ? " inside" : ""}${inside?.out ? " bar-out" : ""}${codeOnly ? " code-only" : ""}${chatLeft ? " chat-left" : ""}`}
      style={{ "--cs-side": `${sideW}px`, "--cs-chat": `${chatShown}px` } as React.CSSProperties}
    >
      <AskBridge />
      {railed ? <Rail c={c} /> : <SideBar c={c} />}
      {!railed && folder && !narrow && (
        <div
          className="cs-split"
          role="separator"
          aria-orientation="vertical"
          title={t("codeSpace.resizeTip")}
          onPointerDown={drag("side")}
          onDoubleClick={() => resetW("side")}
        />
      )}
      {narrow && peek && <div className="cs-shade" onClick={() => setPeek(false)} />}

      {/* (Files that are open stay loaded while only the chat shows.) */}
      {(editing || (inside && tabs.length > 0)) && (
        <div className="cs-edit" hidden={!editing}>
          {codeOnly && inside.head}
          {inside && !tabs.length ? (
            <NoFile c={c} />
          ) : (
            <>
              <EditorGroups ctx={ctx} />
              <StatusBar c={c} />
            </>
          )}
        </div>
      )}
      {editing && (
        <div
          className="cs-split"
          role="separator"
          aria-orientation="vertical"
          title={t("codeSpace.resizeTip")}
          onPointerDown={drag("chat")}
          onDoubleClick={() => resetW("chat")}
        />
      )}
      <div className="cs-chat">
        {inside && !codeOnly && inside.head}
        {children}
      </div>
      {note && (
        <div className="cs-toast">
          <div className={`toast${note.ok ? "" : " warn"}`}>
            {note.ok ? <Check /> : <TriangleAlert />}
            <span>{note.text}</span>
            <button type="button" className="icon-btn" title={t("common:actions.close")} onClick={() => setNote(null)}>
              <X />
            </button>
          </div>
        </div>
      )}
      {picking && (
        <FolderPicker start={folder} recent={info?.recent || []} onPick={onFolder} onClose={() => setPicking(false)} />
      )}
    </div>
  );
}
