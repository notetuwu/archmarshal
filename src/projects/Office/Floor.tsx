// The office's floor: its rooms, each a picture with everyone at their desks, and how many are away. A desk is
// hovered to name who sits there, and clicked (or Enter) to open its card.
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { SeatState } from "../office-art";
import type { SeatedRoom } from "./seat";
import { deskOf } from "./useCard";
import { STATES, type PChat } from "./types";
import { Room } from "./Room";

export function Floor({
  floor,
  rooms,
  away,
  px,
  width,
  size,
  cell,
  neon,
  stateOf,
  titleOf,
  onScroll,
  setTip,
  pickDesk,
}: {
  floor: RefObject<HTMLDivElement | null>;
  rooms: SeatedRoom[];
  away: number;
  px: number;
  width: number;
  size: number;
  cell: number;
  neon: boolean;
  stateOf: (c: PChat) => SeatState;
  titleOf: (c: PChat) => string;
  onScroll: () => void;
  setTip: (tip: { id: string; x: number; y: number } | null) => void;
  pickDesk: (id: string, byKey?: boolean) => void;
}) {
  const { t } = useTranslation("projects");
  return (
    <div
      className="of-floor"
      onScroll={onScroll}
      onPointerMove={(e) => {
        const id = deskOf(e)?.dataset.chat;
        setTip(id ? { id, x: e.clientX, y: e.clientY } : null);
      }}
      onPointerLeave={() => setTip(null)}
      onClick={(e) => {
        const id = deskOf(e)?.dataset.chat;
        if (id) pickDesk(id);
      }}
      onKeyDown={(e) => {
        const id = deskOf(e)?.dataset.chat;
        if (id && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          pickDesk(id, true);
        }
      }}
    >
      <div className="of-rooms" ref={floor}>
        {px > 0 &&
          rooms.map((r) => (
            <Room
              key={r.id}
              look={r.look}
              width={width}
              size={size}
              neon={neon}
              px={px}
              cell={cell}
              seats={r.chats.map((c) => {
                const s = stateOf(c);
                return { id: c.id, state: s, label: `${titleOf(c)}, ${t(STATES[s])}` };
              })}
            />
          ))}
        {away > 0 && <p className="of-away">{t("office.away", { count: away })}</p>}
      </div>
    </div>
  );
}
