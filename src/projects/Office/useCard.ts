// The card beside a desk in the office: where it stands (at the right of the side bar, or the left, or under or over
// the desk where neither has room), and when it closes by itself (a click elsewhere, Escape, the window resized).
import { useEffect, useLayoutEffect, type RefObject } from "react";

/** The desk an event happened on (its picture's group), if any. */
export const deskOf = (e: { target: EventTarget | null }) =>
  (e.target as Element | null)?.closest?.<SVGGElement>(".of-desk") || null;

/** `open`: the chat whose card is open; `card` and `floor`: the card's and the rooms' elements. */
export function useCard(
  open: string | null,
  card: RefObject<HTMLDivElement | null>,
  floor: RefObject<HTMLDivElement | null>,
  close: () => void,
) {
  const deskEl = (id: string) =>
    floor.current?.querySelector<SVGGElement>(`.of-desk[data-chat="${CSS.escape(id)}"]`) || null;

  // The card stands beside its desk: at the right, or the left, or under or over it where neither has room.
  useLayoutEffect(() => {
    const box = card.current,
      desk = open ? deskEl(open) : null;
    floor.current?.querySelectorAll(".of-desk.on").forEach((d) => {
      if (d !== desk) d.classList.remove("on");
    });
    if (open && !desk) return close();
    if (!box || !desk) return;
    desk.classList.add("on");
    const b = desk.querySelector(".of-ring")!.getBoundingClientRect(),
      pane = floor.current!.getBoundingClientRect(),
      w = box.offsetWidth,
      h = box.offsetHeight;
    // (Clear of the side bar, so the other desks stay in reach.)
    const right = pane.right + 8 + w < innerWidth - 8,
      left = b.left - 10 - w > 8;
    const x = right ? pane.right + 8 : left ? b.left - w - 10 : (b.left + b.right - w) / 2;
    const y = right || left ? b.top : b.bottom + 10 + h < innerHeight - 8 ? b.bottom + 10 : b.top - h - 10;
    box.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
    box.style.top = `${Math.max(8, Math.min(y, innerHeight - h - 8))}px`;
  });
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!card.current?.contains(e.target as Node) && !(floor.current?.contains(e.target as Node) && deskOf(e)))
        close();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        const d = deskEl(open);
        close();
        d?.focus();
      }
    };
    const gone = () => close();
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc, true);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc, true);
      window.removeEventListener("resize", gone);
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
}
