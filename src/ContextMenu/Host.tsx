// Draws the menu that's open from a list of entries (store.ts). It leaves the keyboard where it was, so what's
// selected stays so and an entry works on it.
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { listenGeneral } from "./general";
import { Item } from "./Item";
import { listenNative } from "./native";
import { PageItems } from "./PageItems";
import { Pop } from "./Pop";
import { closeMenu, useOpenMenu, type Entry } from "./store";

type Real = Exclude<Entry, "-" | false | null | undefined | "">;

export function MenuHost() {
  const { t } = useTranslation("common");
  const open = useOpenMenu();
  useEffect(() => {
    const ends = [listenGeneral(), listenNative()];
    return () => ends.forEach((end) => end());
  }, []);
  if (!open) return null;
  const there = open.entries.filter((e): e is Real | "-" => !!e);
  const rows = there.filter((e, i) => e !== "-" || (there[i + 1] && there[i + 1] !== "-" && i > 0));
  if (rows[0] === "-") rows.shift();
  return (
    <>
      {open.cover && <div className="ctx-cover" />}
      <Pop
        key={`${open.x},${open.y}`}
        at={{ x: open.x, y: open.y }}
        onClose={closeMenu}
        label={t("contextMenu.aria")}
        still
      >
        {rows.map((e, i) =>
          e === "-" ? (
            <hr key={i} />
          ) : (
            <Item
              key={i}
              icon={e.icon}
              label={e.label}
              hint={e.hint}
              title={e.title}
              disabled={e.off}
              onClick={() => {
                closeMenu();
                e.run();
              }}
            />
          ),
        )}
        <PageItems close={closeMenu} first={!rows.length} app={open.cover} />
      </Pop>
    </>
  );
}
