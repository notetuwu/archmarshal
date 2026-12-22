// "Pick up where you left off" on the Overview: the chats opened last, as cards with what they said last, where they
// stand, their model and when they were opened and active.
import { Trans, useTranslation } from "react-i18next";
import type { ChatRun } from "../../../shared/projects";
import { RunMark } from "../parts";
import { chatMenu } from "./ChatRow";
import { agoWords, type standing } from "./helpers";
import type { PChat } from "./types";

export function RecentCards({
  recent,
  st,
  activeAt,
  modelName,
  runs,
  opened,
  inSight,
  onOpen,
  onBeside,
  del,
}: {
  recent: PChat[];
  st: (c: PChat) => ReturnType<typeof standing>;
  activeAt: (c: PChat) => number;
  modelName: (id?: string) => string;
  runs: Record<string, ChatRun>;
  opened: Record<string, number>;
  inSight: Set<string>;
  onOpen: (chat: string) => void;
  onBeside: (chat: string) => void;
  del: (c: PChat) => void;
}) {
  const { t } = useTranslation("projects");
  return (
    <div className="pj-ov-cards">
      {recent.map((c) => {
        const s = st(c),
          here = inSight.has(c.id);
        return (
          <button
            key={c.id}
            type="button"
            className={`pj-ov-card ${s.kind}`}
            onClick={() => onOpen(c.id)}
            onContextMenu={(e) => chatMenu(e, c, { onOpen, onBeside, del, runs })}
            title={c.title || t("page.newChat")}
          >
            <span className="pj-ov-card-top">
              <RunMark run={runs[c.id]} unread={s.kind === "new"} />
              <b>{c.title || t("page.newChat")}</b>
            </span>
            <span className="pj-ov-card-said">
              {s.doing ? (
                <i>{s.doing}</i>
              ) : c.last ? (
                <>
                  {c.last.from === "user" ? (
                    <Trans
                      t={t}
                      i18nKey="overview.lastYouCard"
                      values={{ text: c.last.text || t("overview.noMessages") }}
                      components={{ i: <i /> }}
                    />
                  ) : c.last.from === "chat" ? (
                    <Trans
                      t={t}
                      i18nKey="overview.lastChatCard"
                      values={{ text: c.last.text || t("overview.noMessages") }}
                      components={{ i: <i /> }}
                    />
                  ) : (
                    c.last.text || t("overview.noMessages")
                  )}
                </>
              ) : (
                <i>{t("overview.noMessages")}</i>
              )}
            </span>
            <span className="pj-ov-card-foot">
              <span className={`pj-ov-state ${s.kind}`} title={s.doing || undefined}>
                {s.word}
              </span>
              {c.model && <span title={t("overview.modelTip")}>{modelName(c.model)}</span>}
              <span>{here ? t("overview.openNow") : t("overview.opened", { when: agoWords(opened[c.id]) })}</span>
              <span>{t("overview.active", { when: agoWords(activeAt(c)) })}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
