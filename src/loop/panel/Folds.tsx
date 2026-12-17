// What a loop would have asked (each with a line to answer it) and what it assumed, folded at the end of its panel.
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import type { LoopState } from "../../../shared/loop";
import { loopOpen } from "../words";
import { Reply } from "./Reply";
import { ticked } from "./ticked";

export function Folds({ l, chatId, failed }: { l: LoopState; chatId: string; failed: (e: unknown) => void }) {
  const { t } = useTranslation("projects");
  const over = !loopOpen(l);
  return (
    <>
      {l.questions.length > 0 && (
        <details className="loop-fold" open={over || undefined}>
          <summary>
            <ChevronRight /> {t("loopPanel.questions")} <span>{l.questions.length}</span>
          </summary>
          <ul>
            {l.questions.map((q, i) => (
              <li key={i}>
                <span>{ticked(q)}</span>
                <Reply chatId={chatId} about={q} onError={failed} />
              </li>
            ))}
          </ul>
        </details>
      )}
      {l.assumptions.length > 0 && (
        <details className="loop-fold">
          <summary>
            <ChevronRight /> {t("loopPanel.assumptions")} <span>{l.assumptions.length}</span>
          </summary>
          <ul>
            {l.assumptions.map((a, i) => (
              <li key={i}>
                <span>{ticked(a)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
