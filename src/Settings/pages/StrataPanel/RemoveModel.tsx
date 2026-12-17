// The button that takes a model of Strata away entirely, asked first.
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import { askConfirm } from "../../../Ask";
import { post } from "../../../api";
import { gbs } from "../../../strataWords";
import type { Strata } from "./state";

/** Take a model away entirely: its files go from the disk and its settings with them. The files another model uses
 *  stay (its run config says which those are); the model running now is stopped first. */
export function RemoveModel({ s, m }: { s: Strata; m: { id: string } }) {
  const { t } = useTranslation("settings");
  const { info, working, paused, act, setNote } = s;
  return (
    <button
      className="icon-btn"
      title={t("strata.deleteTip", { model: m.id })}
      disabled={!info.managed || working || paused}
      onClick={async () => {
        if (
          !(await askConfirm({
            ask: t("strata.deleteConfirm", { model: m.id }),
            ok: t("common:actions.delete"),
            danger: true,
          }))
        )
          return;
        act(() =>
          post<{ gone: number; bytes: number }>("/api/strata/remove", { id: m.id }).then((r) =>
            setNote(t("strata.deleted", { size: gbs(r.bytes) })),
          ),
        );
      }}
    >
      <Trash2 />
    </button>
  );
}
