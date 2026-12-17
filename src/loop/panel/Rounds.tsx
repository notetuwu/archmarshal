// A loop's rounds in its panel, the newest first (the four latest until all are asked for).
import { useTranslation } from "react-i18next";
import type { LoopRound, LoopState } from "../../../shared/loop";
import { loopBusy, roundOf } from "../words";
import { Round } from "./Round";

export function Rounds({
  l,
  chatId,
  rounds,
  allRounds,
  onAll,
  onShow,
  onShot,
}: {
  l: LoopState;
  chatId: string;
  /** The rounds, the newest first. */ rounds: LoopRound[];
  /** Every round shown, not only the latest four. */ allRounds: boolean;
  onAll: () => void;
  onShow: (n: number) => void;
  onShot: (name: string) => void;
}) {
  const { t } = useTranslation("projects");
  const n = roundOf(l),
    busy = loopBusy(l),
    shownRounds = allRounds ? rounds : rounds.slice(0, 4);
  return (
    <section className="loop-sec">
      <h4>
        {t("loopPanel.rounds")} <span>{t("loopPanel.roundsOf", { count: rounds.length, max: l.maxRounds })}</span>
      </h4>
      <ol className="loop-rounds">
        {shownRounds.map((r) => (
          <Round
            key={r.n}
            r={r}
            chatId={chatId}
            now={busy && r.n === n && !r.endedAt}
            onShow={() => onShow(r.n)}
            onShot={onShot}
          />
        ))}
      </ol>
      {rounds.length > shownRounds.length && (
        <button type="button" className="link-btn" onClick={onAll}>
          {t("loopPanel.showAllRounds", { count: rounds.length })}
        </button>
      )}
    </section>
  );
}
