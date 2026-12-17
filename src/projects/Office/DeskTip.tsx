// The name of who sits at the desk the pointer is over, and what they're doing, beside the pointer.
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { SeatState } from "../office-art";
import { STATES, type PChat } from "./types";

export function DeskTip({
  tip,
  who,
  titleOf,
  stateOf,
  doing,
}: {
  tip: { x: number; y: number };
  who: PChat;
  titleOf: (c: PChat) => string;
  stateOf: (c: PChat) => SeatState;
  doing: (c: PChat) => string;
}) {
  const { t } = useTranslation("projects");
  return createPortal(
    <div
      className="of-tip"
      style={{
        left: Math.min(tip.x + 14, innerWidth - 270),
        top: tip.y > innerHeight - 90 ? tip.y - 62 : tip.y + 18,
      }}
    >
      <b>{titleOf(who)}</b>
      <span>{doing(who) || t(STATES[stateOf(who)])}</span>
    </div>,
    document.body,
  );
}
