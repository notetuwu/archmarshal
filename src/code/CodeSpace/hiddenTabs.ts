// The side bar's tabs the person hid (kept in the browser, the same for every project), and the menu that hides them
// and brings them back: a right-click on a tab, or beside them.
import { useSyncExternalStore, type MouseEvent } from "react";
import i18n from "i18next";
import { Check, EyeOff } from "lucide-react";
import { openMenu } from "../../ContextMenu";
import { kept } from "../files";
import type { Core } from "./core";

const KEY = "hidden-side-tabs";
let hidden: string[] = kept.get<string[]>(KEY, []);
if (!Array.isArray(hidden)) hidden = [];
const hear = new Set<() => void>();
function hide(id: string, on: boolean) {
  hidden = on ? [...hidden, id] : hidden.filter((x) => x !== id);
  kept.set(KEY, hidden);
  for (const f of [...hear]) f();
}
export const useHiddenTabs = () =>
  useSyncExternalStore(
    (f) => {
      hear.add(f);
      return () => void hear.delete(f);
    },
    () => hidden,
  );

/** The menu of the tabs. `id`: the one that was clicked. */
export function tabsMenu(e: MouseEvent, { allTabs, sideTab, showSide }: Core, id?: string) {
  const shown = allTabs.filter((x) => !hidden.includes(x.id)),
    at = allTabs.find((x) => x.id === id),
    only = i18n.t("code:codeSpace.lastTab");
  const turn = (tab: string, off: boolean) => {
    // (The one that's hidden gives way to the first that stays.)
    if (off && tab === sideTab) showSide(shown.find((x) => x.id !== tab)!.id);
    hide(tab, off);
  };
  const last = (tab: string) => shown.length === 1 && shown[0].id === tab;
  openMenu(e, [
    at &&
      !hidden.includes(at.id) && {
        icon: EyeOff,
        label: i18n.t("code:codeSpace.hideTab", { name: i18n.t(`code:${at.name}`) }),
        off: last(at.id),
        title: last(at.id) ? only : undefined,
        run: () => turn(at.id, true),
      },
    "-",
    ...allTabs.map((x) => {
      const on = !hidden.includes(x.id);
      return {
        icon: on ? Check : undefined,
        label: i18n.t(`code:${x.name}`),
        off: last(x.id),
        title: last(x.id) ? only : undefined,
        run: () => turn(x.id, on),
      };
    }),
  ]);
}
