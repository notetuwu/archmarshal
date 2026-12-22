// Basalt's settings: where the engine and the packs are, the model's settings
// (BasaltModelOptions.tsx), the RAM cap, how long it stays loaded, its address, and the check of the setup.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { post } from "../../../api";
import type { AiDraft, Change } from "../../useAiSaving";
import { BasaltModelOptions } from "./BasaltModelOptions";

const RAM_CAPS = [16, 24, 32, 48, 0];

export function BasaltOptions({ ai, change }: { ai: AiDraft; change: Change }) {
  const { t } = useTranslation("settings");
  const [checked, setChecked] = useState<string | null>(null);
  const check = async () => {
    setChecked(t("local.basalt.checking"));
    try {
      setChecked((await post<{ text: string }>("/api/basalt/doctor", {})).text);
    } catch (e) {
      setChecked((e as Error).message);
    }
  };
  return (
    <>
      <label className="field" title={t("local.basalt.folderHint")}>
        {t("local.basalt.folder")}
        <input value={ai.basaltDir} onChange={(e) => change({ basaltDir: e.target.value }, true)} spellCheck={false} />
      </label>
      <label className="field" title={t("local.basalt.packsHint")}>
        {t("local.basalt.packsPath")}
        <input
          value={ai.basaltPacks}
          onChange={(e) => change({ basaltPacks: e.target.value }, true)}
          spellCheck={false}
        />
      </label>
      <BasaltModelOptions ai={ai} change={change} />
      <div className="set-row">
        <span title={t("local.basalt.ramTip")}>{t("local.basalt.ram")}</span>
        <div className="seg">
          {RAM_CAPS.map((n) => (
            <button key={n} className={ai.basaltRam === n ? "on" : ""} onClick={() => change({ basaltRam: n })}>
              {n ? `${n} GB` : t("local.basalt.ramAuto")}
            </button>
          ))}
        </div>
      </div>
      <div className="set-row">
        <span title={t("local.strata.keepTip")}>{t("local.strata.keep")}</span>
        <div className="seg">
          {(
            [
              [15, "local.strata.keepOptions.min15"],
              [60, "local.strata.keepOptions.h1"],
              [240, "local.strata.keepOptions.h4"],
              [0, "local.strata.keepOptions.always"],
            ] as const
          ).map(([n, label]) => (
            <button key={n} className={ai.basaltIdle === n ? "on" : ""} onClick={() => change({ basaltIdle: n })}>
              {t(label)}
            </button>
          ))}
        </div>
      </div>
      <details className="fold set-more">
        <summary>{t("local.basalt.advanced")}</summary>
        <label className="field">
          {t("local.basalt.address")}
          <input
            value={ai.basaltUrl}
            onChange={(e) => change({ basaltUrl: e.target.value }, true)}
            placeholder="http://127.0.0.1:8000"
            spellCheck={false}
          />
        </label>
        <button className="btn small" onClick={check}>
          {t("local.basalt.check")}
        </button>
        {checked !== null && <pre>{checked}</pre>}
      </details>
    </>
  );
}
