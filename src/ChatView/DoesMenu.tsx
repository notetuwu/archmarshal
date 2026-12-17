// What the chat does (talk, use the apps, work in a folder) and deep research for the next message: the menu, and
// beside it what it may do unasked; in a project, only the research switch.
import { useTranslation } from "react-i18next";
import { Bot, MessageCircle, SquareTerminal, Telescope } from "lucide-react";
import { PickMenu } from "../PickMenu";
import type { Does } from "./types";
import type { ChatCtx } from "./useChat";

export function DoesMenu({ c }: { c: ChatCtx }) {
  const { t } = useTranslation("chat");
  const { code, inProject, does, pickDoes, talk, web, deep, agent, chatMode } = c;
  return (
    <>
      {(code.offered || !code.on || code.mode) && (
        <div className="cp-group">
          {!inProject && (
            <PickMenu<Does>
              value={does}
              head={t("does.head")}
              title={t("does.tip", { mode: t(`does.${does}.label`) })}
              onPick={pickDoes}
              choices={[
                { id: "chat", icon: MessageCircle, label: t("does.chat.label"), tip: t("does.chat.tip") },
                { id: "agent", icon: Bot, label: t("does.agent.label"), tip: t("does.agent.tip") },
                ...(code.offered
                  ? [
                      {
                        id: "code" as const,
                        icon: SquareTerminal,
                        label: t("does.code.label"),
                        tip: code.cant || t("does.code.tip"),
                        off: !!code.cant,
                      },
                    ]
                  : []),
                ...(talk.on
                  ? []
                  : [
                      {
                        id: "research" as const,
                        icon: Telescope,
                        label: t("deep.label"),
                        tip: web ? t("deep.tip") : t("deep.needsWebTip"),
                        extra: true,
                        on: deep && web,
                      },
                    ]),
              ]}
            />
          )}
          {code.on ? code.mode : agent && chatMode.button}
        </div>
      )}
      {inProject && !talk.on && (
        <button
          type="button"
          className={`cp-tool cp-mode cp-deep${deep && web ? " on" : ""}`}
          aria-pressed={deep && web}
          title={web ? t("deep.tip") : t("deep.needsWebTip")}
          onClick={() => pickDoes("research")}
        >
          <Telescope />
        </button>
      )}
    </>
  );
}
