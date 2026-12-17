// A card's chips: short coloured words beside a title.
import type { Chip } from "../../shared/protocol";

export const Chips = ({ chips }: { chips?: Chip[] }) =>
  chips?.length ? (
    <>
      {chips.map((c, i) => (
        <span key={i} className={`chip${c.tone ? ` ${c.tone}` : ""}`}>
          {c.text}
        </span>
      ))}
    </>
  ) : null;
