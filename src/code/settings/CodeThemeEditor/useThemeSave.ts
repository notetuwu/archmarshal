// Saving an own code theme as it's edited: while a colour is dragged in the picker, changes come many a second, so the
// last one of each frame is saved (and one still waiting when the editor closes).
import { useEffect, useRef } from "react";
import { saveOwn } from "../../ext/codeTheme/store";
import type { OwnLook, OwnTheme, UiKey } from "../../ext/codeTheme/own";

export function useThemeSave(theme: OwnTheme) {
  // Changes come many a second while a colour is dragged in the picker: the last one of each frame is saved.
  const waiting = useRef<{ t: OwnTheme; frame: number } | null>(null);
  const save = (t: OwnTheme) => {
    if (waiting.current) {
      waiting.current.t = t;
      return;
    }
    waiting.current = {
      t,
      frame: requestAnimationFrame(() => {
        const w = waiting.current;
        waiting.current = null;
        if (w) saveOwn(w.t);
      }),
    };
  };
  useEffect(
    () => () => {
      const w = waiting.current;
      if (w) {
        cancelAnimationFrame(w.frame);
        saveOwn(w.t);
      }
    },
    [],
  );
  const now = () => waiting.current?.t || theme;
  const setKind = (id: string, look: OwnLook | null) => {
    const t = now(),
      kinds = { ...t.kinds };
    if (look && (look.color || look.style !== undefined)) kinds[id] = look;
    else delete kinds[id];
    save({ ...t, kinds });
  };
  const setUi = (key: UiKey, c: string | null) => {
    const t = now(),
      ui = { ...t.ui };
    if (c) ui[key] = c;
    else delete ui[key];
    save({ ...t, ui });
  };
  return { waiting, save, now, setKind, setUi };
}
