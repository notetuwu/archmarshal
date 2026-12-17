// How a room looks, in the office's setup dialog: the button that shows its kind and colour, and under the row the
// choice itself (a picture of the room, its kinds and its colours).
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { ROOM_COLOURS, ROOM_KINDS, type RoomColour, type RoomKind } from "../../../shared/office";
import { cellFor } from "../office-pixel";
import { Room } from "./Room";
import { COLOURS, KINDS } from "./setup-rooms";

type Look = { kind: RoomKind; colour: RoomColour };

/** The button that shows a room's look; `id`: the room ("": the open office), `looking`: the one whose choice is open. */
export function LookButton({
  id,
  v,
  looking,
  setLooking,
  dotOf,
}: {
  id: string;
  v: Look;
  looking: string | null;
  setLooking: (f: (l: string | null) => string | null) => void;
  dotOf: (c: RoomColour) => string;
}) {
  const { t } = useTranslation("projects");
  return (
    <button
      type="button"
      className="btn of-look"
      aria-expanded={looking === id}
      title={t("office.setup.lookTip")}
      onClick={() => setLooking((l) => (l === id ? null : id))}
    >
      <i style={{ background: dotOf(v.colour) }} />
      <span>{t(KINDS[v.kind])}</span>
      <ChevronDown />
    </button>
  );
}

/** The choice of a room's look: its picture as it would be, then its kinds and its colours. */
export function LookChoice({
  name,
  v,
  set,
  neon,
  dotOf,
}: {
  name: string;
  v: Look;
  set: (w: { kind?: RoomKind; colour?: RoomColour }) => void;
  neon: boolean;
  dotOf: (c: RoomColour) => string;
}) {
  const { t } = useTranslation("projects");
  return (
    <div className="of-choice">
      <Room
        look={{ name, ...v }}
        seats={[]}
        width={389}
        neon={neon}
        px={389}
        cell={cellFor(389, window.devicePixelRatio || 1, [0])}
      />
      <div className="of-chips" role="radiogroup" aria-label={t("office.setup.look")}>
        {ROOM_KINDS.map((k) => (
          <button
            type="button"
            key={k}
            role="radio"
            aria-checked={v.kind === k}
            className={`chip${v.kind === k ? " on" : ""}`}
            onClick={() => set({ kind: k })}
          >
            {t(KINDS[k])}
          </button>
        ))}
      </div>
      <div className="of-chips" role="radiogroup" aria-label={t("office.setup.colour")}>
        {ROOM_COLOURS.map((c) => (
          <button
            type="button"
            key={c}
            role="radio"
            aria-checked={v.colour === c}
            className={`of-dot${v.colour === c ? " on" : ""}`}
            title={t(COLOURS[c])}
            aria-label={t(COLOURS[c])}
            style={{ background: dotOf(c) }}
            onClick={() => set({ colour: c })}
          />
        ))}
      </div>
    </div>
  );
}
