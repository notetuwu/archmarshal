// One item of a loop's checklist: ticked or not and by whom, reworded, dropped or put back, with what showed it met.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Pencil, Undo2, X } from "lucide-react";
import type { LoopItem } from "../../../shared/loop";
import { Reword } from "./Reword";
import { ticked } from "./ticked";

export function Item({ it, onChange }: { it: LoopItem; onChange: (to: Partial<LoopItem>) => void }) {
  const { t } = useTranslation("projects");
  const [wording, setWording] = useState(false),
    [more, setMore] = useState(false);
  const done = it.state === "done",
    dropped = it.state === "dropped";
  const metLine =
    it.by === "check"
      ? t("loopPanel.item.metByCheck")
      : it.by === "judge"
        ? t("loopPanel.item.metByJudge")
        : it.by === "builder"
          ? t("loopPanel.item.metByBuilder")
          : it.by === "person"
            ? t("loopPanel.item.metByPerson")
            : t("loopPanel.item.met");
  const tickTip = dropped
    ? t("loopPanel.item.removedTip")
    : done
      ? [metLine, it.evidence, t("loopPanel.item.untick")].filter(Boolean).join("\n")
      : `${it.by === "builder" && it.evidence ? t("loopPanel.item.notMetBuilder") : t("loopPanel.item.notMet")}\n${t("loopPanel.item.tick")}`;
  return (
    <li className={`loop-item ${it.state}`}>
      <button
        type="button"
        className="loop-tick"
        role="checkbox"
        aria-checked={done}
        disabled={dropped}
        title={tickTip}
        onClick={() => onChange({ state: done ? "open" : "done", by: "person" })}
      >
        {done && <Check />}
      </button>
      <div className="loop-item-main">
        {wording ? (
          <Reword
            text={it.text}
            onDone={(t) => {
              setWording(false);
              if (t) onChange({ text: t, by: "person" });
            }}
          />
        ) : (
          <span
            className={`loop-item-text${it.evidence && !dropped ? " can" : ""}`}
            title={dropped ? undefined : it.evidence ? t("loopPanel.item.textDetailsTip") : t("loopPanel.item.textTip")}
            onClick={() => {
              if (it.evidence) setMore((m) => !m);
            }}
            onDoubleClick={() => {
              if (!dropped) setWording(true);
            }}
          >
            {ticked(it.text)}
            {(it.own || it.by === "person") && (
              <small title={it.own ? t("loopPanel.item.addedTip") : t("loopPanel.item.setTip")}>
                {t("loopPanel.item.you")}
              </small>
            )}
          </span>
        )}
        {it.evidence && !dropped && !wording && (!done || more) && (
          <button
            type="button"
            className={`loop-evidence${more ? " open" : ""}`}
            aria-expanded={more}
            title={more ? t("loopPanel.collapseTip") : t("loopPanel.expandTip")}
            onClick={() => setMore((m) => !m)}
          >
            {it.evidence}
          </button>
        )}
      </div>
      <span className="loop-item-acts">
        {dropped ? (
          <button
            type="button"
            className="icon-btn"
            title={t("loopPanel.item.restoreTip")}
            onClick={() => onChange({ state: "open", by: "person" })}
          >
            <Undo2 />
          </button>
        ) : (
          <>
            <button
              type="button"
              className="icon-btn"
              title={t("common:actions.edit")}
              onClick={() => setWording(true)}
            >
              <Pencil />
            </button>
            <button
              type="button"
              className="icon-btn"
              title={t("loopPanel.item.removeTip")}
              onClick={() => onChange({ state: "dropped", by: "person" })}
            >
              <X />
            </button>
          </>
        )}
      </span>
    </li>
  );
}
