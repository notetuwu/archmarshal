// The head of Settings' page: the place's name (with the way back inside Local models), the saving note, and the
// buttons to look for models again and to close.
import { useTranslation } from "react-i18next";
import { ArrowLeft, Check, ChevronRight, RefreshCw, X } from "lucide-react";
import type { Local, Place, SettingsAt } from "./at";
import { PLACES } from "./places";
import { SAVED, SAVING } from "./useAiSaving";

interface Props {
  place: Place;
  local: Local;
  note: string;
  go: (to: SettingsAt) => void;
  onModels: () => void;
  onClose: () => void;
}

export function SettingsHead({ place, local, note, go, onModels, onClose }: Props) {
  const { t } = useTranslation("settings");
  const placeName = (id: Place) => t(PLACES.find((p) => p.id === id)!.label);
  const here = PLACES.find((p) => p.id === place)!;
  const LOCAL_NAMES: Record<Exclude<Local, "">, string> = {
    ollama: "Ollama",
    strata: "Strata",
    basalt: "Basalt",
    other: t("local.other.name"),
    network: t("network.name"),
    games: t("gameMode.name"),
  };
  const noteText = note === SAVED ? t("common:actions.saved") : note === SAVING ? t("head.saving") : note;
  return (
    <div className="dialog-head set-head">
      {place === "local" && local ? (
        <h3>
          <button className="icon-btn" title={t("common:actions.back")} onClick={() => go({ place: "local" })}>
            <ArrowLeft />
          </button>
          <button className="set-crumb" onClick={() => go({ place: "local" })}>
            {placeName("local")}
          </button>
          <ChevronRight className="set-sep" />
          {LOCAL_NAMES[local]}
        </h3>
      ) : (
        <h3>{t(here.label)}</h3>
      )}
      {note && (
        <span className={`set-note${note === SAVED || note === SAVING ? "" : " warn"}`}>
          {note === SAVED && <Check />}
          {noteText}
        </span>
      )}
      {place === "local" && (
        <button className="icon-btn" title={t("head.refreshModels")} onClick={onModels}>
          <RefreshCw />
        </button>
      )}
      <button className="icon-btn" title={t("common:actions.closeEscTip")} onClick={onClose}>
        <X />
      </button>
    </div>
  );
}
