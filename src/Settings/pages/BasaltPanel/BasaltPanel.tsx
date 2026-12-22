// Basalt's page: what it's doing, the model packs there are, and its settings.
import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import { useTranslation } from "react-i18next";
import { basaltAct, useBasalt } from "../../../basalt";
import { formatNumber } from "../../../i18n/format";
import type { AiDraft, Change } from "../../useAiSaving";
import { BasaltHero } from "./BasaltHero";
import { BasaltOptions } from "./BasaltOptions";

interface Props {
  ai: AiDraft;
  change: Change;
  onChanged: () => void;
}
/** What was asked for, kept while it's asked whether a model that's answering may be cut off. */
export type Act = (path: "start" | "stop", body?: object, force?: boolean) => void;

export function BasaltPanel({ ai, change, onChanged }: Props) {
  const { t } = useTranslation("settings");
  const { status, look } = useBasalt(true);
  const [note, setNote] = useState("");
  const [ask, setAsk] = useState<{ path: "start" | "stop"; body: object } | null>(null);
  // (A model started or stopped, or packs found: the page's list of models is read again.)
  const turn = status ? `${status.state}|${status.model}|${status.packs.length}` : "";
  const seen = useRef("");
  useEffect(() => {
    if (seen.current && turn !== seen.current) onChanged();
    seen.current = turn;
  }, [turn, onChanged]);

  const act: Act = async (path, body = {}, force = false) => {
    setNote("");
    setAsk(null);
    try {
      if ((await basaltAct(path, { ...body, force })).busy) setAsk({ path, body });
    } catch (e) {
      setNote((e as Error).message);
    }
    void look();
  };
  return (
    <>
      {status && <BasaltHero s={status} wanted={ai.basaltCtx} act={act} />}
      {ask && (
        <div className="strata-note" role="alertdialog">
          <span className="warn">{t("local.basalt.busy")}</span>
          <button className="btn small" onClick={() => setAsk(null)}>
            {t("common:actions.cancel")}
          </button>
          <button className="btn small primary" onClick={() => act(ask.path, ask.body, true)}>
            {t("local.basalt.doIt")}
          </button>
        </div>
      )}
      {note && <span className="warn">{note}</span>}
      {!!status?.packs.length && (
        <>
          <span className="sub">{t("local.basalt.packs")}</span>
          <div className="box strata-settings">
            {status.packs.map((p) => (
              <div className="set-row" key={p.path} title={p.path}>
                <span>
                  {p.name} <small className="muted">{formatNumber(Math.round(p.size / 1e9))} GB</small>
                </span>
                <button
                  className="btn small"
                  disabled={
                    !status.managed || !!status.problem || status.state === "starting" || status.model === p.name
                  }
                  onClick={() => act("start", { model: p.name })}
                >
                  <Play /> {t("local.basalt.start")}
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      <span className="sub">{t("local.basalt.settingsHead")}</span>
      <div className="box strata-settings">
        <BasaltOptions ai={ai} change={change} />
      </div>
    </>
  );
}
