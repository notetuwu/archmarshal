// One round of a loop in its panel's list: how long, what it changed, its checks, the judge's verdict, its pictures.
import type { ReactNode } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Check, TriangleAlert } from "lucide-react";
import type { LoopRound } from "../../../shared/loop";
import { formatTime } from "../../i18n/format";
import { shotUrl } from "../actions";
import { worked } from "../words";

const clock = (at: number) => formatTime(at);

/** One round, in a line: how long, how much it changed, how its checks went, what the judge still misses, and what it
 *  looked like. A click shows it in the conversation. */
export function Round({
  r,
  chatId,
  now,
  onShow,
  onShot,
}: {
  r: LoopRound;
  chatId: string;
  now: boolean;
  onShow: () => void;
  onShot: (name: string) => void;
}) {
  const { t } = useTranslation("projects");
  const mins = r.endedAt ? (r.endedAt - r.startedAt) / 60000 : 0,
    c = r.changed,
    shots = r.shots || [];
  const said: ReactNode = r.verdict ? (
    r.verdict.done ? (
      <span className="ok">{t("loopPanel.roundRow.allMet")}</span>
    ) : r.verdict.missing[0] ? (
      r.verdict.missing.length > 1 ? (
        t("loopPanel.roundRow.missingMore", { item: r.verdict.missing[0], count: r.verdict.missing.length - 1 })
      ) : (
        t("loopPanel.roundRow.missing", { item: r.verdict.missing[0] })
      )
    ) : null
  ) : (
    r.note || r.summary || null
  );
  const saidTitle = r.verdict
    ? `${r.verdict.by ? `${t("loopPanel.roundRow.judgedBy", { by: r.verdict.by, time: clock(r.verdict.at) })}\n` : ""}${r.verdict.done ? t("loopPanel.roundRow.allMetTip") : r.verdict.missing.map((m) => `• ${m}`).join("\n")}`
    : r.note || r.summary || "";
  return (
    <li className={`loop-round-row${now ? " now" : ""}`}>
      <button
        type="button"
        className="loop-round-main"
        title={`${t("loopPanel.roundRow.tip", { n: r.n, time: clock(r.startedAt) })}${r.summary ? `\n${r.summary}` : ""}`}
        onClick={onShow}
      >
        <b>{t("loopPanel.roundRow.label", { n: r.n })}</b>
        <span className="loop-round-how">
          {now ? (
            <span className="dots">{t("loopPanel.roundRow.inProgress")}</span>
          ) : r.endedAt ? (
            <span>{mins < 1 ? t("loopPanel.roundRow.underMinute") : worked(mins)}</span>
          ) : null}
          {c &&
            (c.files > 0 ? (
              <span>
                <Trans
                  t={t}
                  i18nKey="loopPanel.roundRow.changed"
                  count={c.files}
                  values={{ added: c.added, removed: c.removed }}
                  components={{ add: <b className="add" />, del: <b className="del" /> }}
                />
              </span>
            ) : !now ? (
              <span>{t("loopPanel.roundRow.noChanges")}</span>
            ) : null)}
        </span>
      </button>
      {(r.checks?.length || 0) > 0 && (
        <span className="loop-checks" aria-label={t("loopPanel.roundRow.checksAria")}>
          {r.checks!.map((k, i) =>
            !k.ok && /^look\b/i.test(k.name) ? (
              // (Looking at the pages found something new: an observation for the next round, which doesn't hold up "done".)
              <i
                key={i}
                className="seen"
                title={`${t("loopPanel.roundRow.seenTip", { name: k.name })}${k.detail ? `\n${k.detail}` : ""}`}
              >
                <span>{k.name}</span>
              </i>
            ) : (
              <i
                key={i}
                className={k.ok ? "ok" : "bad"}
                title={`${k.ok ? t("loopPanel.roundRow.passedTip", { name: k.name }) : t("loopPanel.roundRow.failedTip", { name: k.name })}${k.detail ? `\n${k.detail}` : ""}`}
              >
                {k.ok ? <Check /> : <TriangleAlert />}
                <span>{k.name}</span>
              </i>
            ),
          )}
        </span>
      )}
      {said && (
        <span className="loop-verdict" title={saidTitle}>
          {said}
        </span>
      )}
      {shots.length > 0 && (
        <span className="loop-shots">
          {shots.slice(0, 3).map((s) => (
            <button
              type="button"
              key={s.name}
              className="cs-thumb loop-shot"
              title={s.of || s.name}
              onClick={() => onShot(s.name)}
            >
              <img src={shotUrl(chatId, s.name)} alt={s.of || s.name} loading="lazy" draggable={false} />
            </button>
          ))}
          {shots.length > 3 && (
            <button
              type="button"
              className="loop-shot-more"
              title={t("loopPanel.roundRow.morePictures", { count: shots.length - 3 })}
              onClick={() => onShot(shots[3].name)}
            >
              +{shots.length - 3}
            </button>
          )}
        </span>
      )}
    </li>
  );
}
