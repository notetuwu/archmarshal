// Settings' Local models: the list of what runs models on this computer and nearby (Ollama, Strata, other servers
// found, the network, game mode), each with how it stands, leading to its own page.
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import type { ServerView, Source } from "../../shared/types";
import { onNetwork } from "./pages/NetworkPanel";
import { formatNumber } from "../i18n/format";
import type { SettingsAt } from "./at";
import { Status, StrataLinkState } from "./Status";

interface Props {
  sources: Source[];
  servers: ServerView[];
  findLocal: boolean;
  gamesOn: boolean;
  go: (to: SettingsAt) => void;
}

/** The servers found on this computer besides Ollama, Strata and Basalt. */
export const otherLocal = (sources: Source[]) =>
  sources.filter((s) => s.group === "local" && s.id !== "ollama" && s.id !== "strata" && s.id !== "basalt");

export function LocalLinks({ sources, servers, findLocal, gamesOn, go }: Props) {
  const { t } = useTranslation("settings");
  const source = (id: string) => sources.find((s) => s.id === id);
  const found = otherLocal(sources);
  const machines = servers.filter(onNetwork),
    answering = machines.filter((m) => source(m.id)?.models);
  return (
    <>
      <p className="lead">{t("local.lead")}</p>
      <div className="box links">
        <button className="set-link" onClick={() => go({ place: "local", local: "ollama" })}>
          <b>Ollama</b>
          <Status s={source("ollama")} />
          <small>{t("local.ollama.about")}</small>
          <ChevronRight />
        </button>
        <button className="set-link" onClick={() => go({ place: "local", local: "strata" })}>
          <b>Strata</b>
          <StrataLinkState />
          <small>{t("local.strata.about")}</small>
          <ChevronRight />
        </button>
        <button className="set-link" onClick={() => go({ place: "local", local: "basalt" })}>
          <b>Basalt</b>
          <Status s={source("basalt")} />
          <small>{t("local.basalt.about")}</small>
          <ChevronRight />
        </button>
        <button className="set-link" onClick={() => go({ place: "local", local: "other" })}>
          <b>{t("local.other.name")}</b>
          <span className="state">
            {findLocal ? t("local.other.found", { count: found.filter((s) => s.models).length }) : t("local.other.off")}
          </span>
          <small>{t("local.other.about")}</small>
          <ChevronRight />
        </button>
        <button className="set-link" onClick={() => go({ place: "local", local: "network" })}>
          <b>{t("network.name")}</b>
          <span className={`state${machines.length && answering.length === machines.length ? " up" : ""}`}>
            {machines.length
              ? t("network.answering", { count: machines.length, n: formatNumber(answering.length) })
              : t("network.noneYet")}
          </span>
          <small>{t("network.about")}</small>
          <ChevronRight />
        </button>
        <button className="set-link" onClick={() => go({ place: "local", local: "games" })}>
          <b>{t("gameMode.name")}</b>
          <span className={`state${gamesOn ? " up" : ""}`}>{gamesOn ? t("gameMode.isOn") : t("gameMode.isOff")}</span>
          <small>{t("gameMode.about")}</small>
          <ChevronRight />
        </button>
      </div>
    </>
  );
}
