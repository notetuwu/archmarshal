// Ollama's page, the Find tab: a search of ollama.com's library, or a model by its exact name.
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { api } from "../../../api";
import { GetButton } from "./GetButton";
import { LibraryModel } from "./LibraryModel";
import type { Ollama } from "./state";
import type { Lib } from "./types";
import type { Library } from "./useLibrary";

interface Props {
  o: Ollama;
  lib: Library;
  note: string;
  setNote: (s: string) => void;
}

export function FindTab({ o, lib: { q, setQ, found, setFound, tags, setTags }, note, setNote }: Props) {
  const { t } = useTranslation("settings");
  return (
    <div className="box">
      <form
        className="search-box"
        onSubmit={(e) => {
          e.preventDefault();
          setFound(null);
          setNote("");
          api<Lib[]>(`/api/ollama/library?q=${encodeURIComponent(q)}`)
            .then(setFound)
            .catch((err) => {
              setFound([]);
              setNote((err as Error).message);
            });
        }}
      >
        <Search />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("ollama.findPlaceholder")} />
      </form>
      {/^[\w.\-/]+:[\w.\-]+$/.test(q.trim()) && (
        <div className="src">
          <b>{q.trim()}</b>
          <GetButton o={o} name={q.trim()} />
          <small>{t("ollama.exactName")}</small>
        </div>
      )}
      {found && (
        <div className="rows">
          {found
            .filter((m) => !m.cloudOnly)
            .slice(0, 12)
            .map((m) => (
              <LibraryModel key={m.name} o={o} m={m} tg={tags[m.name]} setTags={setTags} />
            ))}
          {!found.length && !note && (
            <div className="src">
              <span className="muted">{t("ollama.nothingFound")}</span>
            </div>
          )}
        </div>
      )}
      {!found && <span className="muted small">{t("ollama.findHint")}</span>}
    </div>
  );
}
