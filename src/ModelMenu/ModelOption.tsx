// One model in the model menu: its name, whether it runs or starts when picked, what it can do, and a tick when
// it's the chat's.
import { Check, Eye, Wrench } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ModelInfo } from "../../shared/types";

interface Props {
  m: ModelInfo;
  /** It's the chat's model. */
  on: boolean;
  onPick: () => void;
  /** One of Strata's installed models that isn't running (picking it starts it), and isn't being started now. */
  sleeping: boolean;
  running: boolean;
  /** Being got or started now: how far along (a share of the download, or "starting"). */
  coming: string | null;
}

export function ModelOption({ m, on, onPick, sleeping, running, coming }: Props) {
  const { t } = useTranslation("chat");
  return (
    <button type="button" role="option" aria-selected={on} className={`menu-item${on ? " on" : ""}`} onClick={onPick}>
      <span className="grow">
        {m.name}
        {sleeping && <small className="menu-hint"> {t("models.startsWhenPicked")}</small>}
      </span>
      {running && <span className="state up menu-state">{t("models.running")}</span>}
      {coming !== null && <span className="state busy menu-state">{coming}</span>}
      {m.tools && (
        <span className="cap" title={t("models.toolsTip")}>
          <Wrench />
        </span>
      )}
      {m.vision && (
        <span className="cap" title={t("models.visionTip")}>
          <Eye />
        </span>
      )}
      {on ? <Check className="tick" /> : <span className="tick" />}
    </button>
  );
}
