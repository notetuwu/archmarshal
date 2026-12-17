// The Overview's sort menu: by when a chat was opened, when it was active, or by name; the choice is kept.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown } from "lucide-react";
import { kept } from "../../code/files";
import { useAway } from "../useAway";
import { SORTS, sortLabel, type Sort } from "./helpers";

export function SortMenu({ sort, setSort }: { sort: Sort; setSort: (s: Sort) => void }) {
  const { t } = useTranslation("projects");
  const [sorting, setSorting] = useState(false);
  const sortEl = useAway(sorting, () => setSorting(false));
  const sortName = sortLabel(sort);
  return (
    <div className="menu-wrap pj-ov-sort" ref={sortEl}>
      <button
        type="button"
        className={`btn small${sorting ? " open" : ""}`}
        aria-haspopup="menu"
        aria-expanded={sorting}
        title={t("overview.sortTip")}
        onClick={() => setSorting((o) => !o)}
      >
        <span>{sortName}</span>
        <ChevronDown />
      </button>
      {sorting && (
        <div className="menu down pj-pop right" role="menu">
          <div className="menu-head">
            <span>{t("overview.sortBy")}</span>
          </div>
          {SORTS.map((k) => (
            <button
              key={k}
              type="button"
              role="menuitemradio"
              aria-checked={sort === k}
              className={`menu-item${sort === k ? " on" : ""}`}
              onClick={() => {
                setSort(k);
                kept.set("portal-pj-sort", k);
                setSorting(false);
              }}
            >
              <span className="grow">{sortLabel(k)}</span>
              {sort === k && <Check className="tick" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
