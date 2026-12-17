// The rows of the office's setup dialog: a room (its name, its look, how many agents it would have, the words that
// say who sits there, the way to remove it), and the open office's row, which only has a look.
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import type { RoomColour, RoomKind } from "../../../shared/office";
import type { Draft } from "./setup-rooms";
import { LookButton, LookChoice } from "./LookChoice";

/** How a row sees the choice of looks: which one is open, and the colour of a dot. */
type Look = {
  looking: string | null;
  setLooking: (f: (l: string | null) => string | null) => void;
  dotOf: (c: RoomColour) => string;
};

export function RoomRow({
  r,
  count,
  look,
  neon,
  change,
  onRemove,
}: {
  r: Draft;
  count: number;
  look: Look;
  neon: boolean;
  change: (id: string, what: Partial<Draft>) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation("projects");
  const { looking, dotOf } = look;
  return (
    <div className="of-row" data-room={r.id}>
      <div className="of-row-line">
        <input
          value={r.name}
          maxLength={24}
          placeholder={t("office.setup.name")}
          aria-label={t("office.setup.name")}
          onChange={(e) => change(r.id, { name: e.target.value })}
        />
        <LookButton id={r.id} v={r} {...look} />
        <span className="of-count">{t("office.setup.chats", { count })}</span>
        <button type="button" className="icon-btn" title={t("office.setup.remove")} onClick={onRemove}>
          <X />
        </button>
      </div>
      <input
        value={r.words}
        placeholder={t("office.setup.words")}
        aria-label={t("office.setup.wordsAria", { name: r.name })}
        onChange={(e) => change(r.id, { words: e.target.value })}
      />
      {looking === r.id && (
        <LookChoice
          name={r.name || t("office.setup.name")}
          v={r}
          set={(w) => change(r.id, w)}
          neon={neon}
          dotOf={dotOf}
        />
      )}
    </div>
  );
}

/** The open office's row: where everyone sits whom no room's words name; it only has a look. */
export function OpenRow({
  name,
  open,
  setOpen,
  count,
  look,
  neon,
}: {
  name: string;
  open: { kind: RoomKind; colour: RoomColour };
  setOpen: (f: (o: { kind: RoomKind; colour: RoomColour }) => { kind: RoomKind; colour: RoomColour }) => void;
  count: number;
  look: Look;
  neon: boolean;
}) {
  const { t } = useTranslation("projects");
  const { looking, dotOf } = look;
  return (
    <div className="of-row">
      <div className="of-row-line">
        <b className="of-row-name">{name}</b>
        <LookButton id="" v={open} {...look} />
        <span className="of-count">{t("office.setup.chats", { count })}</span>
        <span className="of-row-gap" />
      </div>
      {looking === "" && (
        <LookChoice name={name} v={open} set={(w) => setOpen((o) => ({ ...o, ...w }))} neon={neon} dotOf={dotOf} />
      )}
    </div>
  );
}
