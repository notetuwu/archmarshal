// How a source of models stands, as a small coloured word in Settings' lists (Status), and Strata's own (StrataLinkState).
import { useTranslation } from "react-i18next";
import type { Source } from "../../shared/types";
import { useStrataNow } from "../StrataStart";
import { stateWords } from "../strataWords";
import { i18n } from "../i18n";

/** The states the server gives a source (server/ai/), as keys; any other note is the server's own message. */
const SOURCE_NOTES: Record<string, string> = {
  "not running": "status.notRunning",
  "no key": "status.noKey",
  "not found": "status.notFound",
  "not reachable": "status.notReachable",
  "not answering": "status.notAnswering",
  "the key was refused": "status.keyRefused",
  "running, no models yet": "status.noModels",
};
/** Strata's state in the list of local models: what it's doing, as its own page and the model menu say it (one look
 *  for all of them, useStrataNow), not how many models it has. */
export function StrataLinkState() {
  const now = useStrataNow(true);
  if (!now) return <span className="state">{i18n.t("settings:status.notChecked")}</span>;
  const said = stateWords(now);
  return <span className={`state ${said.tone}`}>{said.text}</span>;
}

export function Status({ s }: { s?: Source }) {
  const { t } = useTranslation("settings");
  if (!s) return <span className="state">{t("status.notChecked")}</span>;
  if (s.models) return <span className="state up">{t("status.models", { count: s.models })}</span>;
  const said = SOURCE_NOTES[s.note];
  return (
    <span className={`state${s.note === "not running" || s.note === "no key" ? "" : " down"}`}>
      {said ? t(said) : s.note || t("status.nothingFound")}
    </span>
  );
}
