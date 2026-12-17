// The notice above the message box when the model suggests a skill it doesn't have (the "skills_suggest" tool): it
// rises out of the box's top edge, says why, and offers the suggestion's buttons.
import { BookOpen, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Action, Card } from "../shared/protocol";
import type { Part } from "../shared/types";

type Tool = Extract<Part, { type: "tool" }>;
/** A tool part that is such a suggestion. In the conversation it shows as the tool's pill only. */
export const isSkillNotice = (p: Part): p is Tool & { card: Card } =>
  p.type === "tool" && p.app === "skills" && p.name === "skills_suggest" && p.status === "done" && !!p.card?.title;

/** The suggestions that were dismissed or acted on: kept while the tab is open. */
const KEY = "portal-skill-notices-done";
export function noticesDone(): Set<string> {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(KEY) || "[]"));
  } catch {
    return new Set();
  }
}
export function noticeDone(id: string) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify([...noticesDone(), id].slice(-200)));
  } catch {
    /* remembered until the page is loaded again */
  }
}

/** `onAction` does what the button says (the same way a card's button does); `onDismiss` takes the notice away. */
export function SkillNotice({
  card,
  onAction,
  onDismiss,
}: {
  card: Card;
  onAction: (a: Action) => void;
  onDismiss: () => void;
}) {
  const { t } = useTranslation("chat");
  return (
    <div className="skill-notice" role="status">
      <BookOpen />
      <div className="skill-notice-text">
        <b>{card.title}</b>
        {card.text && <span>{card.text}</span>}
        {!!card.actions?.length && (
          <div className="skill-notice-acts">
            {card.actions.map((a, i) => (
              <button
                key={i}
                type="button"
                className={`btn small${a.primary ? " primary" : ""}`}
                onClick={() => onAction(a)}
              >
                {a.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <button type="button" className="icon-btn" title={t("common:actions.dismiss")} onClick={onDismiss}>
        <X />
      </button>
    </div>
  );
}
