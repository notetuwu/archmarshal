// Two parts of a computer's row in Settings → Other computers: how its server stands, and the models it has.
import { useTranslation } from "react-i18next";
import type { ServerView, Source } from "../../../../shared/types";
import { formatNumber } from "../../../i18n/format";
import { gb, testLine, type Test } from "./words";

/** How a computer's server stands, as the list of models last found it. */
export function ServerState({ s, src }: { s: ServerView; src: Source | undefined }) {
  const { t } = useTranslation("settings");
  if (!src) return <span className="state">{t("status.notChecked")}</span>;
  if (src.models)
    return (
      <span className={`state${src.stale ? "" : " up"}`} title={src.stale ? t("network.staleTip") : undefined}>
        {src.stale
          ? t("network.stale", { count: src.models })
          : src.ms != null
            ? t("network.answers", { count: src.models, ms: formatNumber(src.ms) })
            : t("status.models", { count: src.models })}
      </span>
    );
  if (src.note === "not answering")
    return <span className="state down">{t("network.notAnswering", { name: s.name })}</span>;
  if (src.note === "running, no models yet") return <span className="state">{t("status.noModels")}</span>;
  return <span className="state down">{src.note === "the key was refused" ? t("status.keyRefused") : src.note}</span>;
}

/** The models a computer has, once looked at (or that it's being asked, or why it can't say). */
export function MachineModels({ s, m }: { s: ServerView; m: Test | "loading" | undefined }) {
  const { t } = useTranslation("settings");
  if (!m || m === "loading") return <small className="muted">{t("network.listing", { name: s.name })}</small>;
  if (!m.ok) return <small className="warn">{testLine(t, m, s.name)}</small>;
  if (!m.models.length)
    return <small className="muted">{s.kind === "ollama" ? t("network.noModelsOllama") : t("network.noModels")}</small>;
  return (
    <>
      {m.models.map((x) => (
        <div className="src size" key={x.name}>
          <span>{x.name}</span>
          {x.loaded ? <span className="state up">{t("ollama.loaded")}</span> : <span />}
          <small>
            {[x.size ? t("strata.gb", { size: gb(x.size) }) : "", x.params || ""].filter(Boolean).join(" · ")}
          </small>
        </div>
      ))}
      {s.kind === "ollama" && <small className="muted">{t("network.pullThere")}</small>}
    </>
  );
}
