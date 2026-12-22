// The end of every right-click menu: Refresh, and Inspect where there's a window that can (the installed app's own; a
// page can't open a browser's tools itself).
import { RefreshCw, SquareDashedMousePointer } from "lucide-react";
import { useTranslation } from "react-i18next";
import { available, COMMANDS, keysOf, label, run } from "../commands";
import { Item } from "./Item";

const PAGE = [
  { id: "window.reload", icon: RefreshCw, words: "contextMenu.refresh" },
  { id: "window.inspect", icon: SquareDashedMousePointer, words: "contextMenu.inspect" },
];

/** Those there are now. */
export const pageItems = () => PAGE.filter((p) => COMMANDS.some((c) => c.id === p.id && available(c)));

export function PageItems({
  close,
  first,
  app,
}: {
  close: () => void;
  /** Nothing stands above them. */ first?: boolean;
  /** For an app's page: only that is loaded again. */ app?: boolean;
}) {
  const { t } = useTranslation("common");
  const here = pageItems();
  return (
    <>
      {!first && here.length > 0 && <hr />}
      {here.map((p) => {
        const key = keysOf(p.id)[0];
        return (
          <Item
            key={p.id}
            icon={p.icon}
            label={t(p.words)}
            hint={key && label(key)}
            onClick={() => {
              close();
              run(app && p.id === "window.reload" ? "app.reload" : p.id);
            }}
          />
        );
      })}
    </>
  );
}
