// The terminal drawer's height (Drawer.tsx): dragged by its grip and kept, or maximized to all the room its place has.
import { useLayoutEffect, useState, type RefObject } from "react";
import { H_MIN, H_OR } from "./store";

export function useDrawerSize(drawer: RefObject<HTMLElement | null>) {
  const [h, setH] = useState(() => {
    const n = Number(localStorage.getItem("term-h"));
    return n >= H_MIN && n <= 900 ? n : H_OR;
  });
  const [max, setMax] = useState(false),
    [room, setRoom] = useState(0);

  // Maximized: as tall as the room the drawer's place has (the page's height, less nothing), kept as the window changes.
  useLayoutEffect(() => {
    if (!max) return;
    const measure = () => setRoom(drawer.current?.parentElement?.clientHeight || window.innerHeight);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [max]);
  return { h, setH, max, setMax, room };
}

/** The drawer's height and whether it's maximized. */
export type Size = ReturnType<typeof useDrawerSize>;
