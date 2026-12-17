// Ollama's page, the Installed tab: the models it has (each can be deleted), and the ones downloading.
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import { askConfirm } from "../../../Ask";
import { api } from "../../../api";
import { GetButton } from "./GetButton";
import { gb, type Ollama } from "./state";

export function HaveTab({ o, onFind }: { o: Ollama; onFind: () => void }) {
  const { t } = useTranslation("settings");
  const { info, have, act } = o;
  return (
    <div className="box">
      <div className="rows">
        {info.models.map((m) => (
          <div className="src" key={m.name}>
            <b>{m.name}</b>
            <span className="row" style={{ gridRow: "1 / span 2", gridColumn: 2, flexWrap: "nowrap" }}>
              {m.loaded && <span className="state up">{t("ollama.loaded")}</span>}
              <button
                className="icon-btn"
                title={t("strata.deleteTip", { model: m.name })}
                onClick={async () => {
                  if (
                    await askConfirm({
                      ask: t("ollama.deleteConfirm", { model: m.name, size: gb(m.size) }),
                      ok: t("common:actions.delete"),
                      danger: true,
                    })
                  )
                    act(() => api("/api/ollama/model", { method: "DELETE", body: JSON.stringify({ name: m.name }) }));
                }}
              >
                <Trash2 />
              </button>
            </span>
            <small>{[gb(m.size), m.params, m.quant].filter(Boolean).join(" · ")}</small>
          </div>
        ))}
        {!info.models.length && (
          <div className="src">
            <span className="muted">{t("noneYet")}</span>
            <button className="btn small" onClick={onFind}>
              {t("strata.findTab")}
            </button>
          </div>
        )}
        {info.pulls
          .filter((p) => !have.has(p.name) && !p.done)
          .map((p) => (
            <div className="src" key={p.name}>
              <b>{p.name}</b>
              <GetButton o={o} name={p.name} />
              <small>{t("ollama.downloading")}</small>
            </div>
          ))}
      </div>
    </div>
  );
}
