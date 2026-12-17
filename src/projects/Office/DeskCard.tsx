// The card beside a desk in the office: who it is, what it's doing and said last, who started it, which room it sits
// in (to move it), Fire (which deletes the chat), and Open, the only way to the chat from here.
import type { RefObject } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, Trash2, X } from "lucide-react";
import type { ChatRun } from "../../../shared/projects";
import { onBoard, seatOf, type ProjectOffice } from "../../../shared/office";
import type { SeatState } from "../office-art";
import { agoWords } from "../Overview";
import { STATES, type PChat } from "./types";

export interface DeskCardProps {
  at: PChat;
  card: RefObject<HTMLDivElement | null>;
  byId: Map<string, PChat>;
  bosses: Map<string, string>;
  all: Record<string, ChatRun>;
  kept: ProjectOffice;
  titleOf: (c: PChat) => string;
  stateOf: (c: PChat) => SeatState;
  doing: (c: PChat) => string;
  roomName: (id: string) => string;
  busyNow: (c: PChat) => boolean;
  moving: boolean;
  setMoving: (m: boolean | ((m: boolean) => boolean)) => void;
  setOpen: (id: string | null) => void;
  firing: boolean;
  fireNote: string;
  fire: (c: PChat) => Promise<void>;
  move: (chat: string, room: string) => void;
  close: () => void;
  onOpen: (chat: string) => void;
}

export function DeskCard(props: DeskCardProps) {
  const { at, card, byId, bosses, all, kept, titleOf, stateOf, doing, roomName, busyNow } = props;
  const { moving, setMoving, setOpen, firing, fireNote, fire, move, close, onOpen } = props;
  const { t } = useTranslation("projects");
  return createPortal(
    <div className="of-card" ref={card} role="dialog" aria-label={titleOf(at)}>
      <header>
        <h3>{titleOf(at)}</h3>
        <button type="button" className="icon-btn" title={t("common:actions.close")} onClick={close}>
          <X />
        </button>
      </header>
      <div className={`of-card-state ${stateOf(at)}`}>
        <i />
        <b>{t(STATES[stateOf(at)])}</b>
        <span>
          {stateOf(at) === "working" || stateOf(at) === "waiting"
            ? t("office.started", { when: agoWords(all[at.id]?.since) })
            : agoWords(all[at.id]?.since || at.updatedAt)}
        </span>
      </div>
      {doing(at) && <div className="of-doing">{doing(at)}</div>}
      {at.last?.text && (
        <p className="of-last">
          {at.last.from === "user" ? t("office.lastYou", { text: at.last.text }) : at.last.text}
        </p>
      )}
      {!onBoard(at) && byId.has(at.startedBy!) && (
        <button
          type="button"
          className="link-btn of-boss"
          onClick={() => {
            setMoving(false);
            setOpen(at.startedBy!);
          }}
        >
          {t("office.startedBy", { title: titleOf(byId.get(at.startedBy!)!) })}
        </button>
      )}
      {fireNote && <div className="msg-error of-fire-note">{fireNote}</div>}
      {moving && (
        <div className="of-move" role="menu" aria-label={t("office.moveTip")}>
          {[...kept.rooms.map((r) => r.id), ""].map((id) => {
            const here = seatOf(at, kept, byId) === id;
            return (
              <button
                type="button"
                role="menuitemradio"
                aria-checked={here}
                key={id}
                className={`menu-item${here ? " on" : ""}`}
                onClick={() => move(at.id, id)}
              >
                <span className="grow">{roomName(id)}</span>
                {here && <Check className="tick" />}
              </button>
            );
          })}
        </div>
      )}
      <footer>
        {onBoard(at) ? (
          <span className="of-role">{t("office.boardMember")}</span>
        ) : bosses.has(at.id) ? (
          <span className="of-role">{t("office.subagent")}</span>
        ) : kept.rooms.length > 0 ? (
          <button
            type="button"
            className="btn small of-room-btn"
            title={t("office.moveTip")}
            aria-expanded={moving}
            onClick={() => setMoving((m) => !m)}
          >
            <span>{roomName(seatOf(at, kept, byId))}</span>
            <ChevronDown />
          </button>
        ) : (
          <span />
        )}
        <span className="of-acts">
          {!bosses.has(at.id) && (
            <button
              type="button"
              className="icon-btn"
              disabled={firing || busyNow(at)}
              title={busyNow(at) ? t("office.fireBusy") : t("office.fireTip")}
              aria-label={t("office.fire")}
              onClick={() => void fire(at)}
            >
              <Trash2 />
            </button>
          )}
          <button
            type="button"
            className="btn small primary of-open"
            onClick={() => {
              const id = bosses.get(at.id) || at.id;
              close();
              onOpen(id);
            }}
          >
            {t("office.open")}
          </button>
        </span>
      </footer>
    </div>,
    document.body,
  );
}
