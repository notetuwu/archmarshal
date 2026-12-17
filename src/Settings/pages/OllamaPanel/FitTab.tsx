// Ollama's page, the tab of models from ollama.com that fit this computer's graphics card.
import { useTranslation } from "react-i18next";
import { formatNumber } from "../../../i18n/format";
import { GetButton } from "./GetButton";
import type { Ollama } from "./state";
import type { Rec } from "./types";

export function FitTab({ o, recs }: { o: Ollama; recs: Rec[] }) {
  const { t } = useTranslation("settings");
  return (
    <div className="box">
      <div className="rows">
        {recs.map((r) => (
          <div className="src" key={r.tag}>
            <b>{r.tag}</b>
            <GetButton o={o} name={r.tag} />
            <small>
              {[
                t("strata.gb", { size: formatNumber(r.sizeGb) }),
                r.context && t("ollama.context", { size: r.context }),
                r.caps.join(", "),
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
            <small>{r.description}</small>
          </div>
        ))}
      </div>
    </div>
  );
}
