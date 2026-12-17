// The To-dos tab's "Ignored" section at the bottom: the folders and files left out, with how many to-dos each
// leaves out, each brought back with a click (or all at once).
import { useState } from "react";
import { ChevronRight, Folder, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../../i18n/format";
import { baseName, dirName, fileKind, kept } from "../../files";
import type { SideProps } from "../types";
import type { Ignored } from "./todo-types";

export function TodoIgnored({
  ignored,
  keepIgnored,
  leftOut,
  roots,
}: {
  ignored: Ignored[];
  keepIgnored: (list: Ignored[]) => void;
  /** How many to-dos and problems each ignored entry leaves out. */
  leftOut: Map<string, number>;
  roots: SideProps["roots"];
}) {
  const { t } = useTranslation("codeTools");
  const count = (n: number, key: string) => t(key, { count: n, n: formatNumber(n) });
  const [ignoredOpen, setIgnoredOpen] = useState(() => kept.get<boolean>("code-todo-ignored-open", false) === true);
  const leftOutN = [...leftOut.values()].reduce((a, b) => a + b, 0);
  return (
    <div className={`cs-sec td-ignored${ignoredOpen ? " open" : ""}`}>
      <div className="td-ignored-head">
        <button
          type="button"
          className="cs-sec-head"
          aria-expanded={ignoredOpen}
          title={ignoredOpen ? t("git.group.collapseTip") : t("git.group.expandTip")}
          onClick={() => {
            setIgnoredOpen(!ignoredOpen);
            kept.set("code-todo-ignored-open", !ignoredOpen);
          }}
        >
          <ChevronRight className={`cs-chev${ignoredOpen ? " open" : ""}`} />
          <span>{t("todo.ignored")}</span>
          <small>{leftOutN ? count(leftOutN, "todo.leftOut") : ""}</small>
          <b>{ignored.length}</b>
        </button>
        {ignoredOpen && (
          <button type="button" className="icon-btn" title={t("todo.restoreAllTip")} onClick={() => keepIgnored([])}>
            <Undo2 />
          </button>
        )}
      </div>
      {ignoredOpen && (
        <div className="cs-sec-body" role="list" aria-label={t("todo.ignored")}>
          {ignored.map((x) => {
            const { Icon, tint } = x.dir ? { Icon: Folder, tint: "" } : fileKind(x.path),
              n = leftOut.get(x.path) || 0;
            // (A folder of the view itself goes by its name.)
            const name = roots.find((r) => r.prefix && r.prefix === `${x.path}/`)?.name || baseName(x.path);
            return (
              <div
                key={x.path}
                role="listitem"
                className="cs-row td-ign"
                title={`${x.path}${x.dir ? "/" : ""}\n${n ? count(n, "todo.leftOut") : t("todo.nothingIgnored")}`}
              >
                <Icon className={`cs-ico${x.dir ? " dir" : tint ? ` t-${tint}` : ""}`} />
                <span className="cs-label">
                  {name}
                  {dirName(x.path) && <small> {dirName(x.path)}</small>}
                </span>
                {n > 0 && <b className="td-n">{formatNumber(n)}</b>}
                <button
                  type="button"
                  className="icon-btn"
                  title={t("todo.restoreTip")}
                  aria-label={t("todo.restoreAria", { path: x.path })}
                  onClick={() => keepIgnored(ignored.filter((y) => y !== x))}
                >
                  <Undo2 />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
