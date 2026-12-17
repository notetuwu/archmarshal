// The model's help under the message box: what to write (or how to answer), the ways to rework what's there, Undo,
// and the model to use.
import { Sparkles, Square, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ModelList } from "../../../shared/types";
import { ModelMenu } from "../../ModelMenu";
import type { Draft } from "./types";

/** The model's ways of changing the text: the task, the key of its name. */
const REWORD: [string, string][] = [
  ["fix", "compose.reworkFix"],
  ["shorter", "compose.reworkShorter"],
  ["formal", "compose.reworkFormal"],
  ["friendly", "compose.reworkFriendly"],
  ["translate", "compose.reworkTranslate"],
];

interface Props {
  d: Draft;
  wish: string;
  setWish: (wish: string) => void;
  writing: boolean;
  busy: string;
  empty: boolean;
  before: string | null;
  ai: (task: string, instruction?: string) => void;
  onStop: () => void;
  onUndo: () => void;
  models: ModelList;
  model: string;
  onModel: (id: string) => void;
  onOpenSettings: () => void;
}

export function ComposeAi(props: Props) {
  const { d, wish, setWish, writing, busy, empty, before, ai, onStop, onUndo } = props;
  const { models, model, onModel, onOpenSettings } = props;
  const { t } = useTranslation("mail");
  return (
    <div className="compose-ai">
      <form
        className="compose-wish"
        onSubmit={(e) => {
          e.preventDefault();
          ai("write", wish);
        }}
      >
        <Sparkles />
        <input
          value={wish}
          onChange={(e) => setWish(e.target.value)}
          disabled={writing}
          placeholder={d.reply ? t("compose.replyPlaceholder") : t("compose.writePlaceholder")}
        />
        {writing ? (
          <button type="button" className="btn small" onClick={onStop}>
            <Square /> {t("common:actions.stop")}
          </button>
        ) : (
          <button className="btn small" disabled={!model || (!wish.trim() && !d.thread && empty)}>
            {!empty && !wish.trim() ? t("compose.improve") : t("compose.write")}
          </button>
        )}
      </form>
      <div className="compose-tools">
        {REWORD.map(([task, label]) => (
          <button key={task} className="link-btn" disabled={!!busy || empty || !model} onClick={() => ai(task)}>
            {busy === task ? t("compose.working") : t(label)}
          </button>
        ))}
        {before !== null && !busy && (
          <button className="link-btn" onClick={onUndo}>
            <Undo2 /> {t("common:actions.undo")}
          </button>
        )}
        <span className="fill" />
        <ModelMenu models={models} value={model} onChange={onModel} onOpenSettings={onOpenSettings} />
      </div>
    </div>
  );
}
