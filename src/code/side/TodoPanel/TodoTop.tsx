// The To-dos tab's top: the filter field, by file or by kind, fold all, look again; then a chip per kind found,
// which hides or shows that kind.
import type { RefObject } from "react";
import { ChevronsDownUp, ChevronsUpDown, ListTree, LoaderCircle, RefreshCw, Tags } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../../i18n/format";
import { kept } from "../../files";
import { FindField } from "../FindField";
import type { KINDS } from "./todo-kinds";
import type { Kind } from "./todo-types";

export function TodoTop({
  query,
  setQuery,
  findEl,
  onFirst,
  byKind,
  setByKind,
  canFold,
  allFolded,
  foldAll,
  busy,
  scan,
  kinds,
  off,
  counts,
  toggleKind,
}: {
  query: string;
  setQuery: (q: string) => void;
  findEl: RefObject<HTMLInputElement | null>;
  onFirst: () => void;
  byKind: boolean;
  setByKind: (on: boolean) => void;
  canFold: boolean;
  allFolded: boolean;
  foldAll: () => void;
  busy: boolean;
  scan: () => Promise<void>;
  kinds: typeof KINDS;
  off: Kind[];
  counts: Record<Kind, number>;
  toggleKind: (k: Kind) => void;
}) {
  const { t } = useTranslation("codeTools");
  const count = (n: number, key: string) => t(key, { count: n, n: formatNumber(n) });
  return (
    <>
      <div className="td-top">
        <FindField
          query={query}
          setQuery={setQuery}
          findEl={findEl}
          placeholder={t("todo.filterPlaceholder")}
          tip={t("todo.filterTip")}
          onFirst={onFirst}
        />
        <button
          type="button"
          className={`icon-btn${byKind ? " on" : ""}`}
          aria-pressed={byKind}
          title={byKind ? t("todo.byFileTip") : t("todo.byKindTip")}
          onClick={() => {
            setByKind(!byKind);
            kept.set("code-todo-group", byKind ? "file" : "kind");
          }}
        >
          {byKind ? <Tags /> : <ListTree />}
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={!canFold}
          title={allFolded ? t("problems.expandAllTip") : t("problems.collapseAllTip")}
          onClick={foldAll}
        >
          {allFolded ? <ChevronsUpDown /> : <ChevronsDownUp />}
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={busy}
          title={busy ? t("todo.scanning") : t("todo.rescanTip")}
          onClick={() => void scan()}
        >
          {busy ? <LoaderCircle className="spin" /> : <RefreshCw />}
        </button>
      </div>
      {kinds.length > 0 && (
        <div className="td-kinds" role="group" aria-label={t("todo.kindsAria")}>
          {kinds.map((k) => {
            const isOff = off.includes(k.id),
              n = counts[k.id];
            return (
              <button
                type="button"
                key={k.id}
                className={`td-kind${isOff ? "" : " on"}`}
                aria-pressed={!isOff}
                title={`${count(n, k.count)}${isOff ? ` · ${t("todo.hidden")}` : ""}`}
                onClick={() => toggleKind(k.id)}
              >
                <k.Icon className={`td-k-${k.id}`} />
                <span>{n > 999 ? "999+" : n}</span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
