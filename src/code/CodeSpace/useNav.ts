// Going back and forward through where the cursor was (../navHistory.ts), and the files opened lately (for Go to a
// file).
import { useEffect, useRef, useState } from "react";
import { kept } from "../files";
import { activeOf } from "../space";
import { NavHistory, mouseNav, type Place } from "../navHistory";
import { ownFile } from "./common";
import type { WithSave } from "./stages";

export function useNav({ now, ed, took, openFile, folder, active, rootEl }: WithSave) {
  // ---- Going back and forward through where the cursor was (navHistory.ts) ----
  /** What follow does by itself while the harness works isn't the person's jumping about. */
  const following = () => {
    const s = now.current;
    return s.follow && !s.paused && !!(s.busy || s.activity?.live);
  };
  const navGo = useRef((_p: Place) => {});
  const [nav] = useState(
    () =>
      new NavHistory(
        () => {
          const p = activeOf(now.current.space),
            at = ownFile(p) ? ed.current?.place(p) : null;
          return p && at ? { path: p, ...at } : null;
        },
        (p) => navGo.current(p),
      ),
  );
  navGo.current = (p) => {
    took();
    openFile(p.path, { pin: true, focus: true });
    let n = 0;
    const t = window.setInterval(() => {
      if (ed.current?.select(p.path, p.line, p.col) || ++n > 80) {
        clearInterval(t);
        nav.arrived();
      }
    }, 50);
  };
  const jumped = (path: string, from: { line: number; col: number }) => {
    if (ownFile(path) && !following()) nav.left({ path, ...from });
  };
  useEffect(() => {
    nav.clear();
  }, [folder, nav]);
  // Another file in front: where the cursor was in the one before is a place to go back to. And the files opened
  // lately, for Go to a file.
  const navWas = useRef<string | null>(null);
  useEffect(() => {
    const was = navWas.current;
    navWas.current = active;
    if (folder && ownFile(active) && was !== active)
      kept.set(
        `code-recent:${folder}`,
        [active, ...kept.get<string[]>(`code-recent:${folder}`, []).filter((p) => p !== active)].slice(0, 30),
      );
    if (!ownFile(active) || was === active || following()) return;
    const from = ownFile(was) ? ed.current?.place(was) : null;
    nav.switched(from ? { path: was!, ...from } : null, active);
  }, [active, nav]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () =>
      rootEl.current ? mouseNav(rootEl.current, { back: () => nav.back(), forward: () => nav.forward() }) : undefined,
    [nav],
  );
  return { nav, jumped };
}
export type NavPart = ReturnType<typeof useNav>;
