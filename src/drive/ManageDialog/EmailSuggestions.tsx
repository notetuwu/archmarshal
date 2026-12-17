// The suggestions under the share dialog's field of addresses (EmailChips.tsx): the addresses invites have gone to
// before, as a popover, so the dialog never cuts it off.
import { useLayoutEffect, useRef, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../Avatar";

/** Drawn while there are suggestions to show; `anchor` is the field it lies under, `reflow` (the number of chips)
 *  places it again when the field grew. */
export function EmailSuggestions({
  anchor,
  hits,
  at,
  reflow,
  onHover,
  onPick,
}: {
  anchor: RefObject<HTMLDivElement | null>;
  hits: string[];
  at: number;
  reflow: number;
  onHover: (i: number) => void;
  onPick: (email: string) => void;
}) {
  const { t } = useTranslation("share");
  const pop = useRef<HTMLDivElement>(null);
  // (Under the field, as wide as it; above it when there's no room below.)
  useLayoutEffect(() => {
    const m = pop.current,
      b = anchor.current;
    if (!m || !b) return;
    try {
      m.showPopover();
    } catch {
      /* shown already */
    }
    const r = b.getBoundingClientRect(),
      h = m.offsetHeight;
    m.style.width = `${r.width}px`;
    m.style.left = `${r.left}px`;
    m.style.top = `${window.innerHeight - r.bottom - 8 >= h ? r.bottom + 4 : r.top - h - 4}px`;
    return () => {
      try {
        m.hidePopover();
      } catch {
        /* gone */
      }
    };
  }, [hits.length, reflow]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={pop} popover="manual" className="menu dv-suggest" role="listbox" onMouseDown={(e) => e.preventDefault()}>
      <div className="menu-head">
        <span>{t("manage.suggested")}</span>
      </div>
      {hits.map((k, i) => (
        <button
          type="button"
          key={k}
          role="option"
          aria-selected={i === at}
          className={`menu-item${i === at ? " on" : ""}`}
          onMouseEnter={() => onHover(i)}
          onClick={() => onPick(k)}
        >
          <Avatar name={k} />
          <span className="grow">{k}</span>
        </button>
      ))}
    </div>
  );
}
