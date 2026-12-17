// A chat with no messages yet: beside something else, a few things to ask about it; on its own page, the welcome
// with the message box in the middle (a project's home, too); and a saved chat that isn't read yet.
import { Trans, useTranslation } from "react-i18next";
import { ArrowRight, FolderOpen, Sparkles } from "lucide-react";
import { sharpenUsed } from "../loop/Sharpen";
import { Mark } from "../Mark";
import { Composer } from "./Composer";
import type { ChatCtx } from "./useChat";

export function SideEmpty({ c, side }: { c: ChatCtx; side: NonNullable<ChatCtx["side"]> }) {
  const { t } = useTranslation("chat");
  const { hidden, send, model } = c;
  return (
    <div className="chat side" hidden={hidden}>
      <div className="chat-log side-empty">
        <div className="side-hints">
          <div className="side-intro">
            <span className="side-badge">
              <Sparkles />
            </span>
            <b>{t("side.title")}</b>
            <span className="muted">
              {side.focus ? (
                <Trans t={t} i18nKey="side.lead" values={{ item: side.focus.label }} components={{ i: <i /> }} />
              ) : (
                t("side.leadAll")
              )}
            </span>
          </div>
          {side.hints.map((h) => (
            <button key={h} onClick={() => send(h, [])} disabled={!model}>
              <span>{h}</span>
              <ArrowRight />
            </button>
          ))}
        </div>
      </div>
      <div className="chat-foot">
        <Composer c={c} />
      </div>
    </div>
  );
}

/** A chat that's there but not read yet: its own layout, quiet, until its messages are in (the welcome showed first
 *  and the conversation jumped in after it). Lines like messages show only if it takes a moment. */
export function ChatWaiting({ c }: { c: ChatCtx }) {
  const { side, code, hidden } = c;
  return (
    <div className={`chat${side ? " side" : ""}${code.on ? " coding" : ""}`} hidden={hidden}>
      <div className="chat-main">
        <div className="chat-log">
          <div className="chat-col chat-wait" aria-busy="true">
            <i />
            <i />
            <i className="mine" />
            <i />
          </div>
        </div>
        <div className="chat-foot">
          <Composer c={c} />
        </div>
      </div>
    </div>
  );
}

export function Welcome({ c }: { c: ChatCtx }) {
  const { t } = useTranslation("chat");
  const { code, hidden, inProject, theme, talk, agent, usable, send } = c;
  return (
    <div className={`chat${code.on ? " coding" : ""}`} hidden={hidden}>
      <div className={`welcome${inProject?.below ? " pj-home" : ""}`}>
        <div className={`mark${inProject ? " pj-mark" : ""}`}>
          {inProject ? (
            <>
              <FolderOpen /> {inProject.name}
            </>
          ) : (
            <>
              <Mark /> {theme.brand}
            </>
          )}
        </div>
        {inProject?.under}
        <p className="tagline">
          {inProject?.below
            ? t("welcome.projectHome")
            : inProject
              ? t("welcome.projectNew", { project: inProject.name })
              : code.on
                ? t("welcome.code")
                : theme.tagline}
        </p>
        {talk.bar}
        <Composer c={c} />
        {code.loop && !sharpenUsed() && <p className="loop-tip">{t("welcome.sharpenTip")}</p>}
        {inProject?.below}
        <div className="suggest">
          {!code.on &&
            agent &&
            usable
              .flatMap((a) => a.examples)
              .slice(0, 4)
              .map((e) => (
                <button key={e} onClick={() => send(e, [])}>
                  {e}
                </button>
              ))}
          {!code.on && agent && !usable.length && <span className="muted">{t("welcome.noApps")}</span>}
        </div>
      </div>
    </div>
  );
}
