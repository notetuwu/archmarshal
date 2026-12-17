// The filter field at the top of the To-dos and Problems tabs: words narrow the list, Escape clears them, the down
// arrow or Enter goes into the list (`onFirst`).
import type { RefObject } from "react";
import { Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";

export function FindField({
  query,
  setQuery,
  findEl,
  placeholder,
  tip,
  onFirst,
}: {
  query: string;
  setQuery: (q: string) => void;
  findEl: RefObject<HTMLInputElement | null>;
  placeholder: string;
  tip: string;
  onFirst: () => void;
}) {
  const { t } = useTranslation("codeTools");
  return (
    <div className="cs-find">
      <Search />
      <input
        ref={findEl}
        value={query}
        spellCheck={false}
        placeholder={placeholder}
        aria-label={placeholder}
        title={tip}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && query) {
            e.stopPropagation();
            setQuery("");
          } else if (e.key === "ArrowDown" || e.key === "Enter") {
            e.preventDefault();
            onFirst();
          }
        }}
      />
      {query && (
        <button
          type="button"
          className="icon-btn"
          title={t("problems.clearTip")}
          onClick={() => {
            setQuery("");
            findEl.current?.focus();
          }}
        >
          <X />
        </button>
      )}
    </div>
  );
}
