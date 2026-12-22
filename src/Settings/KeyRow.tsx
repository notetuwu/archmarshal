// One provider in Settings' Online models: its name and how it stands; Connect (or Change) opens the field for its key.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, Trash2 } from "lucide-react";
import type { CloudId, Source } from "../../shared/types";
import { Status } from "./Status";

export interface Provider {
  id: CloudId;
  name: string;
  /** Where to get a key. */
  url: string;
  note: string;
}

export function KeyRow({
  p,
  hint,
  source,
  typed,
  setTyped,
  save,
}: {
  p: Provider;
  /** The end of the saved key ("" without one). */
  hint: string;
  source?: Source;
  typed: string;
  setTyped: (s: string) => void;
  /** Saves a key ("" removes it); true once it's saved. */
  save: (key: string) => Promise<boolean>;
}) {
  const { t } = useTranslation("settings");
  const [open, setOpen] = useState(!!typed);
  const done = async () => {
    if (typed.trim() && (await save(typed.trim()))) setOpen(false);
  };
  return (
    <div className="set-link still key-link">
      <b>{p.name}</b>
      <small>{t(p.note)}</small>
      <span className="set-act">
        {hint && <Status s={source} />}
        <button type="button" className="btn small" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? t("common:actions.cancel") : hint ? t("cloud.keys.change") : t("cloud.keys.connect")}
        </button>
        {hint && (
          <button
            type="button"
            className="icon-btn"
            title={t("cloud.keys.removeTip", { name: p.name })}
            onClick={() => void save("")}
          >
            <Trash2 />
          </button>
        )}
      </span>
      {open && (
        <div className="key-open">
          <input
            type="password"
            autoComplete="off"
            autoFocus
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void done()}
            placeholder={hint ? t("cloud.keys.savedPlaceholder", { hint }) : t("cloud.keys.pastePlaceholder")}
            aria-label={t("cloud.keys.aria", { name: p.name })}
          />
          <button type="button" className="btn primary small" disabled={!typed.trim()} onClick={() => void done()}>
            {t("common:actions.save")}
          </button>
          <a className="link-btn" href={p.url} target="_blank" rel="noreferrer">
            {t("cloud.keys.get")} <ExternalLink />
          </a>
        </div>
      )}
    </div>
  );
}
