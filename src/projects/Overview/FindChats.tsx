// The Overview's find field over all the chats: by title or last message; Escape clears it.
import { useTranslation } from "react-i18next";
import { Search, X } from "lucide-react";

export function FindChats({ query, setQuery }: { query: string; setQuery: (q: string) => void }) {
  const { t } = useTranslation("projects");
  return (
    <label className="pj-ov-find" title={t("overview.findTip")}>
      <Search />
      <input
        value={query}
        placeholder={t("overview.findPlaceholder")}
        spellCheck={false}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && query) {
            e.stopPropagation();
            setQuery("");
          }
        }}
      />
      {query && (
        <button type="button" className="icon-btn" title={t("common:actions.clear")} onClick={() => setQuery("")}>
          <X />
        </button>
      )}
    </label>
  );
}
