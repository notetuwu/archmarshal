// Search across every chat: titles and what was said.
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import type { ChatSummary } from "../shared/types";
import { ago, api } from "./api";

export function SearchView({ onOpen }: { onOpen: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<ChatSummary[]>([]);
  useEffect(() => {
    const timer = setTimeout(() => { api<ChatSummary[]>(`/api/chats?q=${encodeURIComponent(q)}`).then(setHits).catch(() => setHits([])); }, 150);
    return () => clearTimeout(timer);
  }, [q]);
  return (
    <div className="view padded"><div className="inner">
      <h1>Search</h1>
      <p className="lead">Finds chats by their title or anything said in them.</p>
      <div className="search-box" style={{ marginTop: 16 }}><Search /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your chats…" /></div>
      <div className="results">
        {hits.map((c) => (
          <button key={c.id} className="result" onClick={() => onOpen(c.id)}>
            <b>{c.title}<span className="when">{ago(c.updatedAt)}</span></b>
            {c.snippet && <small>{c.snippet}</small>}
          </button>
        ))}
        {!hits.length && <div className="empty">{q ? `Nothing found for "${q}".` : "No chats yet."}</div>}
      </div>
    </div></div>
  );
}
