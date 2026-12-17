// The line over the office's rooms: how many people are in each state, and the way to divide the office into rooms.
import { useTranslation } from "react-i18next";
import { Pencil } from "lucide-react";
import type { SeatState } from "../office-art";
import { STATES } from "./types";

export function OfficeHead({
  count,
  empty,
  onSetup,
}: {
  count: (s: SeatState) => number;
  empty: boolean;
  onSetup: () => void;
}) {
  const { t } = useTranslation("projects");
  return (
    <div className="of-head">
      {(Object.keys(STATES) as SeatState[]).map((s) => {
        const n = count(s);
        return (
          n > 0 && (
            <span key={s} className={`of-key ${s}`} title={`${n} ${t(STATES[s])}`}>
              <i />
              <b>{n}</b>
              <span className="of-key-word">{t(STATES[s])}</span>
            </span>
          )
        );
      })}
      {empty && <span>{t("office.empty")}</span>}
      <span className="fill" />
      <button
        type="button"
        className="icon-btn"
        title={t("office.setupTip")}
        aria-label={t("office.setupTip")}
        onClick={onSetup}
      >
        <Pencil />
      </button>
    </div>
  );
}
