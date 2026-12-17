// What's seen of files being dragged in Drive (Files.tsx), as Google Drive shows it: a card with the icon and name of the
// one taken hold of, and how many go with it, follows the pointer a little behind; the others fly into it as the drag
// begins. Dropped on a folder it sinks into that folder, whose icon answers; let go anywhere else it goes back to where
// it came from. The drag itself is the browser's (so what can be dropped where stays its business): this only stands
// in for the browser's own picture of it. With reduced motion the card is just there, then gone.

/** Nothing, as the browser's own picture of the drag. (Loaded beforehand: one that isn't yet shows as a globe.) */
const blank = new Image();
blank.src = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const FLYING = 8; // (that many are seen to gather; of hundreds the rest are only counted)
const OUT = "cubic-bezier(.2, .8, .2, 1)";
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const iconOf = (el: Element) => el.querySelector(".dv-pic img, svg");
/** A copy of its icon, in the colour it has in the list (its classes mean nothing outside of Drive's own part of the page). */
const copyOf = (el: Element) => {
  const icon = iconOf(el);
  if (!icon) return null;
  const copy = icon.cloneNode(true) as HTMLElement;
  copy.style.color = getComputedStyle(icon).color;
  return copy;
};

export interface DragCard {
  /** Over a folder that would take it, or no longer. */
  over: (on: boolean) => void;
  /** Dropped on this folder's row or tile. */
  into: (folder: HTMLElement) => void;
}

/** Called in a dragstart: `held` is the row or tile under the pointer, `all` those that go along (itself included, as far
 *  as they're there), `count` how many in all. */
export function dragCard(ev: DragEvent, held: HTMLElement, all: HTMLElement[], name: string, count: number): DragCard {
  ev.dataTransfer?.setDragImage(blank, 0, 0);
  const quiet = still(),
    from = held.getBoundingClientRect(),
    list = held.closest(".dv-body")?.getBoundingClientRect();
  let at = { x: ev.clientX, y: ev.clientY },
    pos = { ...at },
    frame = 0,
    done = false;

  const card = document.createElement("div");
  card.className = `dv-drag${count > 1 ? " many" : ""}`;
  const face = document.createElement("div"),
    label = document.createElement("span"),
    icon = copyOf(held);
  face.className = "dv-drag-face";
  label.textContent = name;
  if (icon) face.append(icon);
  face.append(label);
  card.append(face);
  if (count > 1) {
    const n = document.createElement("b");
    n.textContent = count > 999 ? "999+" : String(count);
    card.append(n);
  }
  const place = () => {
    card.style.transform = `translate(${pos.x + 12}px, ${pos.y + 10}px)`;
  };

  const follow = () => {
    const k = quiet ? 1 : 0.35;
    pos = { x: pos.x + (at.x - pos.x) * k, y: pos.y + (at.y - pos.y) * k };
    place();
    frame = requestAnimationFrame(follow);
  };
  /** The others' icons and names, each from its place into the card. */
  const gather = () => {
    const seen = all
      .filter((el) => {
        if (el === held) return false;
        const r = el.getBoundingClientRect();
        return !list || (r.bottom > list.top && r.top < list.bottom);
      })
      .slice(0, FLYING);
    seen.forEach((el, i) => {
      const pic = iconOf(el),
        r = (pic || el).getBoundingClientRect(),
        fly = document.createElement("div");
      fly.className = "dv-drag-fly";
      const word = document.createElement("span"),
        copy = copyOf(el);
      if (copy) fly.append(copy);
      word.textContent = el.dataset.name || "";
      fly.append(word);
      document.body.append(fly);
      const start = `translate(${r.left}px, ${r.top}px)`,
        stop = `translate(${at.x + 22}px, ${at.y + 18}px) scale(.6)`;
      fly
        .animate(
          [
            { transform: start, opacity: 0.95 },
            { transform: stop, opacity: 0 },
          ],
          { duration: 260, delay: i * 18, easing: OUT, fill: "both" },
        )
        .finished.finally(() => fly.remove());
    });
  };
  // (Not within the dragstart itself: Chrome gives a drag up when the page changes under it there.)
  const begin = setTimeout(() => {
    if (done) return;
    place();
    document.body.append(card);
    if (!quiet) {
      face.animate(
        [
          { transform: "scale(.7)", opacity: 0 },
          { transform: "none", opacity: 1 },
        ],
        { duration: 180, easing: OUT },
      );
      gather();
    }
    frame = requestAnimationFrame(follow);
  }, 0);

  // (A drag that ends says 0, 0 last. Both are heard: `dragover` isn't sent over a framed PDF, `drag` has no place in Firefox.)
  const move = (e: DragEvent) => {
    if (e.clientX || e.clientY) at = { x: e.clientX, y: e.clientY };
  };
  /** Ends the following; the card goes to a place, growing smaller, and is gone. */
  const leave = (to: DOMRect | null) => {
    if (done) return;
    done = true;
    clearTimeout(begin);
    cancelAnimationFrame(frame);
    removeEventListener("drag", move, true);
    removeEventListener("dragover", move, true);
    removeEventListener("dragend", back, true);
    removeEventListener("mousemove", back, true);
    if (!card.isConnected) return;
    if (quiet || !to) return card.remove();
    card
      .animate(
        [
          { transform: card.style.transform, opacity: 1 },
          { transform: `translate(${to.left}px, ${to.top}px) scale(.3)`, opacity: 0 },
        ],
        { duration: 240, easing: OUT, fill: "forwards" },
      )
      .finished.finally(() => card.remove());
  };
  const back = () => leave((iconOf(held) || held).isConnected ? (iconOf(held) || held).getBoundingClientRect() : from);
  addEventListener("drag", move, true);
  addEventListener("dragover", move, true);
  // (The mouse moves freely again: the drag is over, also when its row went meanwhile and no dragend came.)
  addEventListener("dragend", back, true);
  setTimeout(() => {
    if (!done) addEventListener("mousemove", back, true);
  }, 300);

  return {
    over: (on) => card.classList.toggle("over", on),
    into: (folder) => {
      const pic = iconOf(folder);
      leave((pic || folder).getBoundingClientRect());
      if (!quiet)
        pic?.animate([{ transform: "none" }, { transform: "scale(1.35)" }, { transform: "none" }], {
          duration: 320,
          delay: 120,
          easing: "ease-out",
        });
    },
  };
}
