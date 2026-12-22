// The widths of code mode's place: the side bar's and the chat's, dragged and kept; the side bar folded to a rail
// (by its button, or in a narrow room, where it lies over the editor when asked for).
import { useContext, useEffect, useState } from "react";
import { InsideProject } from "../../projects/inside";
import { kept } from "../files";
import { groupsOf } from "../space";
import { CHAT_W, SIDE_W, clamp } from "./common";
import type { CodeState } from "./state";

export function useWidths({ rootEl, folder, editing, space, inside }: CodeState) {
  // ---- How it's laid out (remembered in the browser) ----
  const [sideW, setSideW] = useState(() => kept.get("code-side-w", SIDE_W));
  const [chatW, setChatW] = useState(() => kept.get("code-chat-w", CHAT_W));
  const [rail, setRail] = useState(() => kept.get("code-side-rail", false));
  const [rootW, setRootW] = useState(1200);
  /** In a narrow space the side bar is a rail, and lies over the editor when asked for. */
  const [peek, setPeek] = useState(false);
  // ---- Widths: dragged, and kept ----
  useEffect(() => {
    const el = rootEl.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRootW(el.offsetWidth));
    ro.observe(el);
    setRootW(el.offsetWidth);
    return () => ro.disconnect();
  }, []);
  const chatLeft = useContext(InsideProject).layout.chatSide === "left";
  const narrow = rootW < 760 && editing;
  const railed = !!folder && (narrow ? !peek : rail);
  /** The chat's width beside the editor: what was asked for, as far as the editor keeps room of its own. */
  const sideShown = inside?.out ? 0 : railed || narrow ? 45 : sideW + 1;
  const chatShown = clamp(chatW, 280, rootW - sideShown - (groupsOf(space).length > 1 ? 560 : 400));
  const drag = (which: "side" | "chat") => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget,
      x0 = e.clientX,
      total = rootEl.current?.offsetWidth || 1200;
    const w0 = which === "side" ? sideW : chatShown;
    let w = w0;
    el.setPointerCapture(e.pointerId);
    el.classList.add("on");
    const move = (ev: PointerEvent) => {
      w =
        which === "side"
          ? clamp(w0 + ev.clientX - x0, 170, Math.min(520, total - 420))
          : clamp(w0 + (ev.clientX - x0) * (chatLeft ? 1 : -1), 280, total - sideShown - 300);
      (which === "side" ? setSideW : setChatW)(w);
    };
    const up = () => {
      el.classList.remove("on");
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      kept.set(which === "side" ? "code-side-w" : "code-chat-w", w);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  const resetW = (which: "side" | "chat") => {
    if (which === "side") {
      setSideW(SIDE_W);
      kept.set("code-side-w", SIDE_W);
    } else {
      setChatW(CHAT_W);
      kept.set("code-chat-w", CHAT_W);
    }
  };
  /** The side bar is on its way to or from the rail: its width glides then, and only then. */
  const [sliding, setSliding] = useState(0);
  useEffect(() => {
    if (!sliding) return;
    const timer = setTimeout(() => setSliding(0), 260);
    return () => clearTimeout(timer);
  }, [sliding]);
  const setRailed = (on: boolean) => {
    if (on !== railed) setSliding((n) => n + 1);
    if (narrow) setPeek(!on);
    else {
      setRail(on);
      kept.set("code-side-rail", on);
    }
  };
  return {
    sliding: sliding > 0,
    chatLeft,
    rootW,
    sideShown,
    sideW,
    peek,
    setPeek,
    narrow,
    railed,
    chatShown,
    drag,
    resetW,
    setRailed,
  };
}
export type WidthsPart = ReturnType<typeof useWidths>;
