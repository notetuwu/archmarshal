// The pill in the message box that says how many helpers the chat has, and opens their map.
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ContextUse } from "../../../shared/types";
import { HelperMapHost, type Helper } from "./model";
import { stateOf } from "./words";
import { HelperMap } from "./HelperMap";

export interface Props {
  helpers: Helper[];
  title: string;
  modelName: (id: string) => string;
  model: string;
  context: ContextUse | null;
}

/** The pill in the message box's tools row; nothing while the chat has no helpers. */
export function HelpersPill(p: Props) {
  const { t } = useTranslation("code");
  // The map is the chat's (a helper's card opens it too); without a chat around it, the pill's own.
  const map = useContext(HelperMapHost),
    [own, setOwn] = useState<string | null>(null);
  const at = map.here ? map.at : own,
    setAt = map.here ? map.open : setOwn;
  if (!p.helpers.length) return null;
  const working = p.helpers.filter((h) => stateOf(h.step) === "working").length,
    n = p.helpers.length;
  return (
    <>
      <button
        type="button"
        className={`cp-tool cp-helpers${working ? " on" : ""}`}
        aria-haspopup="dialog"
        onClick={() => setAt("")}
        title={t("helpers.pillTip")}
      >
        <i className={working ? "work" : ""} />
        <span>{working ? t("helpers.pillWorking", { working, count: n }) : t("helpers.pill", { count: n })}</span>
      </button>
      {at !== null && <HelperMap {...p} start={at} onClose={() => setAt(null)} />}
    </>
  );
}
