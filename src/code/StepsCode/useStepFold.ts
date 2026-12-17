// A step of code mode opening and shutting: by itself while it asks to be allowed, by hand otherwise; what it
// unfolds is made when first opened and grows open smoothly; a step that waits is scrolled into sight.
import { useEffect, useRef, useState } from "react";

export function useStepFold(approving: boolean) {
  const [open, setOpen] = useState(approving);
  const byHand = useRef(false);
  useEffect(() => {
    if (approving) setOpen(true);
    else if (!byHand.current) setOpen(false);
  }, [approving]);
  // What it unfolds is made when first opened, and then grows open (and shut) smoothly.
  const [made, setMade] = useState(open),
    [wide, setWide] = useState(open);
  useEffect(() => {
    if (!open) return setWide(false);
    setMade(true);
    const frame = requestAnimationFrame(() => setWide(true));
    return () => cancelAnimationFrame(frame);
  }, [open]);
  const toggle = () => {
    byHand.current = true;
    setOpen((o) => !o);
  };
  // A step that waits for the person's OK is brought to them: scrolled to when it starts waiting, and again once its
  // card has grown open — the chat's own scroll to the end happens while the card is still folded shut, so the Deny
  // and Allow would otherwise sit below what is shown (and a question, docked at the chat's end, is scrolled to twice
  // the same way). Where it already shows in full, the view is left alone.
  const self = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!approving) return;
    const el = self.current,
      log = el?.closest<HTMLElement>(".chat-log");
    if (!el || !log || !el.offsetHeight) return;
    const go = () => {
      const seen = el.getBoundingClientRect(),
        view = log.getBoundingClientRect();
      if (seen.top >= view.top && seen.bottom <= view.bottom) return;
      el.scrollIntoView({
        block: "center",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    };
    go();
    // The card grows open over a short transition: right after it starts the step is still a head row, which can read
    // as "in sight" while the card grows below it unseen. Look once more after the growing has settled.
    const again = setTimeout(go, 350);
    return () => clearTimeout(again);
  }, [approving, wide]);
  return { open, made, wide, toggle, self };
}
