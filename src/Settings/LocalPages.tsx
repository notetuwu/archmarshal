// The pages inside Settings' Local models: Ollama, Strata, the network, game mode and other servers, each with the
// settings of its own that Settings keeps.
import { useTranslation } from "react-i18next";
import type { ModelList, SettingsView } from "../../shared/types";
import { GamesPanel } from "../GamesPanel";
import { NetworkPanel } from "./pages/NetworkPanel";
import { BasaltPanel } from "./pages/BasaltPanel";
import { OllamaPanel } from "./pages/OllamaPanel";
import { StrataPanel } from "./pages/StrataPanel";
import type { Local } from "./at";
import { OtherLocal } from "./OtherLocal";
import { StrataKeepOptions } from "./StrataKeepOptions";
import { StrataStartOptions } from "./StrataStartOptions";
import type { Saving } from "./useAiSaving";

interface Props {
  local: Local;
  saving: Saving;
  settings: SettingsView;
  models: ModelList;
  onSaved: (s: SettingsView) => void;
  onModels: () => void;
}

export function LocalPages({ local, saving, settings, models, onSaved, onModels }: Props) {
  const { t } = useTranslation("settings");
  const { ai, change, send, setNote } = saving;
  const strataModel = settings.ai.strataModel ? settings.ai.strataModel.split("/")[1] : "";
  return (
    <>
      {local === "ollama" && (
        <OllamaPanel onChanged={onModels}>
          <label className="check">
            <input
              type="checkbox"
              checked={ai.autoStart.ollama}
              onChange={(e) => change({ autoStart: { ...ai.autoStart, ollama: e.target.checked } })}
            />{" "}
            {t("local.ollama.autoStart")}
          </label>
          <details className="fold">
            <summary>{t("local.customAddress")}</summary>
            <label className="field">
              {t("local.ollama.address")}
              <input
                value={ai.ollamaUrl}
                onChange={(e) => change({ ollamaUrl: e.target.value }, true)}
                placeholder="http://127.0.0.1:11434"
                spellCheck={false}
              />
            </label>
          </details>
        </OllamaPanel>
      )}

      {local === "strata" && (
        <StrataPanel onChanged={onModels} idle={ai.strataIdle}>
          <StrataStartOptions
            ai={ai}
            change={change}
            ownCtx={saving.ownCtx}
            setOwnCtx={saving.setOwnCtx}
            strataModel={strataModel}
          />
          <StrataKeepOptions ai={ai} change={change} ownRate={saving.ownRate} setOwnRate={saving.setOwnRate} />
        </StrataPanel>
      )}

      {local === "basalt" && <BasaltPanel ai={ai} change={change} onChanged={onModels} />}

      {local === "network" && (
        <NetworkPanel
          servers={settings.ai.servers}
          sources={models.sources}
          save={async (list) => {
            const ok = !!(await send({ servers: list }));
            if (ok) onModels();
            return ok;
          }}
        />
      )}

      {local === "games" && <GamesPanel games={settings.games} onSaved={onSaved} onNote={setNote} />}

      {local === "other" && <OtherLocal sources={models.sources} ai={ai} change={change} />}
    </>
  );
}
