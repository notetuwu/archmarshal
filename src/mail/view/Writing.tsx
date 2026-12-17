// The compose window over Mail (../compose), while an email is written: it tells the chat's mail tools it opened,
// and on closing or sending says so, and looks at the list (and the conversation answered) again.
import { useTranslation } from "react-i18next";
import type { ModelList } from "../../../shared/types";
import { tellDesk } from "../../mailDesk";
import { MailCompose } from "../compose";
import type { Full } from "../types";
import type { Reader } from "./useReader";
import type { Writing as Writes } from "./useWriting";

interface Props {
  writes: Writes;
  senders: string[];
  signatures: Record<string, string>;
  models: ModelList;
  model: string;
  onModel: (id: string) => void;
  onSettings: () => void;
  say: (text: string) => void;
  box: string;
  load: () => void;
  thread: Full | null;
  readThread: Reader["readThread"];
}

export function Writing(props: Props) {
  const { writes, senders, signatures, models, model, onModel, onSettings, say, box, load, thread, readThread } = props;
  const { writing, setWriting, composeRef, opening, setComposeTick, asking, setAsking } = writes;
  const { t } = useTranslation("mail");
  if (!writing) return null;
  return (
    <MailCompose
      key={writing.n}
      first={writing.draft}
      accounts={senders}
      signatures={signatures}
      models={models}
      model={model}
      onModel={onModel}
      onOpenSettings={onSettings}
      desk={composeRef}
      asking={asking}
      onChange={() => setComposeTick((t) => t + 1)}
      onOpened={(s) => {
        if (opening.current) {
          tellDesk({ ack: { id: opening.current, ok: true, compose: s } });
          opening.current = 0;
        }
        setComposeTick((t) => t + 1);
      }}
      onClose={(kept) => {
        setWriting(null);
        setAsking(null);
        if (kept) say(t("toast.savedToDrafts"));
        if (box === "DRAFT") load();
      }}
      onSent={(d) => {
        setWriting(null);
        setAsking(null);
        say(t("toast.sent", { to: d.to || d.cc || d.bcc }));
        if (thread && d.thread === thread.id) readThread({ account: thread.account, id: thread.id }, true);
        if (box === "SENT" || box === "DRAFT") load();
      }}
    />
  );
}
