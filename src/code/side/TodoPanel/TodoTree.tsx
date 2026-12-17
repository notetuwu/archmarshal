// The To-dos tab's list: the rows drawn (at most MAX_ROWS), as a tree the keyboard goes through, and a line when
// there are more rows or more files than were read.
import type { KeyboardEvent, RefObject } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../../i18n/format";
import { MAX_ROWS } from "./todo-kinds";
import { TodoRow } from "./TodoRow";
import type { Row } from "./todo-types";

type RowProps = Omit<Parameters<typeof TodoRow>[0], "r">;

export function TodoTree({
  listEl,
  drawn,
  total,
  more,
  keys,
  ...rowProps
}: RowProps & {
  listEl: RefObject<HTMLDivElement | null>;
  drawn: Row[];
  /** How many rows there are, drawn or not. */
  total: number;
  /** Not every file was read. */
  more: boolean;
  keys: (e: KeyboardEvent) => void;
}) {
  const { t } = useTranslation("codeTools");
  const { sel, setSel } = rowProps;
  return (
    <div
      ref={listEl}
      className="cs-tree td-tree"
      role="tree"
      tabIndex={0}
      aria-label={t("todo.todos")}
      onKeyDown={keys}
      onClick={() => listEl.current?.focus({ preventScroll: true })}
      onFocus={(e) => {
        if (!sel && drawn[0] && e.target === e.currentTarget && e.currentTarget.matches(":focus-visible"))
          setSel(drawn[0].id);
      }}
    >
      {drawn.map((r) => (
        <TodoRow key={r.id} r={r} {...rowProps} />
      ))}
      {total > MAX_ROWS && (
        <div className="cs-row note">
          <span className="cs-label">
            {t("problems.moreRows", { count: total - MAX_ROWS, n: formatNumber(total - MAX_ROWS) })}
          </span>
        </div>
      )}
      {more && (
        <div className="cs-row note">
          <span className="cs-label">{t("todo.more")}</span>
        </div>
      )}
    </div>
  );
}
