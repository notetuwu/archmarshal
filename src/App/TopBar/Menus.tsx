// The top bar's menus (items.ts), those of the page that's shown. One that's open follows the pointer and the
// arrow keys to its neighbours; the keys beside each command are the person's own.
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { available, COMMANDS, keysOf, label, run, useKeysVersion } from "../../commands";
import { useAway } from "../../projects/useAway";
import type { View } from "../types";
import { MENUS } from "./items";

const canRun = (id: string) => COMMANDS.some((c) => c.id === id && available(c));

/** A menu's commands that can be run now, without lines at its ends or two in a row. */
function shownIn(items: string[]) {
  const can = items.filter((id) => id === "-" || canRun(id));
  return can.filter((id, i) => id !== "-" || (i > 0 && can.slice(i + 1).some((x) => x !== "-") && can[i - 1] !== "-"));
}

/** `kind`: the place that's shown; `app`: the name of the app there. */
export function Menus({ kind, app }: { kind: View["kind"]; app: string }) {
  const { t } = useTranslation("common");
  const [open, setOpen] = useState("");
  const bar = useAway(!!open, () => setOpen(""));
  /** Where the keyboard was: it goes back there, so a command works on what the person was in. */
  const back = useRef<HTMLElement | null>(null);
  useKeysVersion();
  // (What can be run is known once the page stands: looked at after each time this is drawn.)
  const [names, setNames] = useState("");
  useLayoutEffect(() => {
    const now = MENUS.filter((m) => (!m.on || m.on.includes(kind)) && (!m.needs || canRun(m.needs)));
    setNames(now.map((m) => m.name).join());
  });
  const menus = MENUS.filter((m) => names.split(",").includes(m.name));
  const show = (name: string) => {
    if (name && !open) back.current = document.activeElement as HTMLElement | null;
    setOpen(name);
  };
  const pick = (id: string) => {
    setOpen("");
    const at = back.current;
    requestAnimationFrame(() => {
      if (at?.isConnected) at.focus();
      run(id);
    });
  };
  const items = () => [...(bar.current?.querySelectorAll<HTMLElement>(".menu .menu-item") || [])];
  const keys = (e: KeyboardEvent) => {
    if (!open) return;
    const side = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0,
      step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!side && !step) return;
    e.preventDefault();
    if (side) {
      const i = menus.findIndex((m) => m.name === open),
        next = menus[(i + side + menus.length) % menus.length].name;
      setOpen(next);
      bar.current?.querySelector<HTMLElement>(`[data-menu="${next}"]`)?.focus();
      return;
    }
    const all = items(),
      at = all.indexOf(document.activeElement as HTMLElement);
    all[at < 0 ? (step > 0 ? 0 : all.length - 1) : (at + step + all.length) % all.length]?.focus();
  };
  return (
    <div className="tb-menus" role="menubar" ref={bar} onKeyDown={keys}>
      {menus.map((m) => (
        <div className="menu-wrap" key={m.name}>
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === m.name}
            data-menu={m.name}
            className={open === m.name ? "open" : ""}
            // (The keyboard stays where it is until something in the menu is picked.)
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => show(open === m.name ? "" : m.name)}
            onPointerEnter={() => open && setOpen(m.name)}
          >
            {m.name === "app" ? app : t(`topBar.${m.name}`)}
          </button>
          {open === m.name && (
            <div className="menu cs-ctx down tb-menu" role="menu">
              {shownIn(m.items).map((id, i) => {
                if (id === "-") return <hr key={i} />;
                const key = keysOf(id)[0];
                return (
                  <button key={id} type="button" role="menuitem" className="menu-item" onClick={() => pick(id)}>
                    <span className="grow">{COMMANDS.find((c) => c.id === id)!.title}</span>
                    {key && <kbd>{label(key)}</kbd>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
