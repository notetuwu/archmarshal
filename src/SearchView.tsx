// Search across every chat: titles and what was said.
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ChatSummary } from "../shared/types";
import { ago, api } from "./api";
import { setSearchWords } from "./appViews";

/** `query`: words to look for, handed over (a chat's go_to); a new `n` each time. */
export function SearchView({
  onOpen,
  query,
}: {
  onOpen: (id: string) => void;
  query?: { q: string; n: number } | null;
}) {
  const { t } = useTranslation("common");
  const [q, setQ] = useState(query?.q || "");
  useEffect(() => {
    if (query) setQ(query.q);
  }, [query]);
  const [hits, setHits] = useState<ChatSummary[]>([]);
  // (The words looked for, for what a turn tells the model of where the person is.)
  useEffect(() => {
    setSearchWords(q);
    return () => setSearchWords("");
  }, [q]);
  useEffect(() => {
    const timer = setTimeout(() => {
      api<ChatSummary[]>(`/api/chats?q=${encodeURIComponent(q)}`)
        .then(setHits)
        .catch(() => setHits([]));
    }, 150);
    return () => clearTimeout(timer);
  }, [q]);
  return (
    <div className="view padded">
      <div className="inner">
        <h1>{t("search.title")}</h1>
        <p className="lead">{t("search.lead")}</p>
        <div className="search-box" style={{ marginTop: 16 }}>
          <Search />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("search.placeholder")} />
        </div>
        <div className="results">
          {hits.map((c) => (
            <button key={c.id} className="result" onClick={() => onOpen(c.id)}>
              <b>
                {c.title}
                <span className="when">{ago(c.updatedAt)}</span>
              </b>
              {c.snippet && <small>{c.snippet}</small>}
            </button>
          ))}
          {!hits.length && <div className="empty">{q ? t("search.noMatch", { query: q }) : t("search.empty")}</div>}
        </div>
      </div>
    </div>
  );
}
