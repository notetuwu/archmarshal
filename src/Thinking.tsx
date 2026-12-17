// How much the model thinks before it answers, beside the model in the message box. One setting for chats and apps and
// one for chats in code mode (settings.ai.strataEffort, codeEffort), so every chat on the page shows the same; a
// conversation only switches it on or off for itself (voice/Talk.tsx). It counts from the next message.
import { useSyncExternalStore } from "react";
import { Brain, Zap } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ModelInfo, SettingsView } from "../shared/types";
import { api, put } from "./api";
import { PickMenu } from "./PickMenu";

type Level = SettingsView["ai"]["strataEffort"];
let now: { chat: Level; code: Level } | null = null,
  saved: (s: SettingsView) => void = () => {};
const subs = new Set<() => void>();
/** The settings as the page has them (App.tsx): at the start and whenever they changed. */
export function thinkingIs(s: SettingsView, onSaved: (s: SettingsView) => void) {
  saved = onSaved;
  if (now?.chat === s.ai.strataEffort && now.code === s.ai.codeEffort) return;
  now = { chat: s.ai.strataEffort, code: s.ai.codeEffort };
  subs.forEach((f) => f());
}
// (An app's chat may have changed it, in its frame or another tab: looked at again when the person comes back here.)
let asked = 0;
const again = () => {
  if (Date.now() - asked < 1500) return;
  asked = Date.now();
  api<SettingsView>("/api/settings").then(
    (s) => {
      if (now && (s.ai.strataEffort !== now.chat || s.ai.codeEffort !== now.code)) saved(s);
    },
    () => {},
  );
};
if (typeof window !== "undefined") window.addEventListener("focus", again);
const set = (what: "chat" | "code", level: Level) => {
  if (!now || now[what] === level) return;
  const was = now;
  now = { ...now, [what]: level };
  subs.forEach((f) => f());
  put<SettingsView>("/api/settings", { ai: what === "code" ? { codeEffort: level } : { strataEffort: level } }).then(
    (s) => saved(s),
    () => {
      now = was;
      subs.forEach((f) => f());
    },
  );
};

interface Props {
  model?: ModelInfo;
  code: boolean;
  /** A conversation's own switch. */
  talk?: { on: boolean; set: (on: boolean) => void };
}
export function ThinkingPick({ model, code, talk }: Props) {
  const { t } = useTranslation("chat");
  const levels = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
    () => now,
  );
  const kind = model?.thinking;
  if (!levels || !kind || (code && kind === "onoff")) return null;
  // Off and on: a conversation, and a model that can only do that. One click is enough.
  if (talk || kind === "onoff") {
    const on = talk ? talk.on : levels.chat !== "off";
    return (
      <button
        type="button"
        className={`cp-tool cp-mode cp-think${on ? " on" : ""}`}
        aria-pressed={on}
        title={on ? t("thinking.onTip") : t("thinking.offTip")}
        onClick={() => (talk ? talk.set(!on) : set("chat", on ? "off" : "high"))}
      >
        {on ? <Brain /> : <Zap />}
        <span className="cp-label">{on ? t("thinking.on") : t("thinking.off")}</span>
      </button>
    );
  }
  const value = code ? levels.code : levels.chat;
  return (
    <PickMenu
      left
      onOpen={again}
      className="cp-keep"
      value={value}
      head={t("thinking.head")}
      title={t("thinking.tip", { level: t(`thinking.levels.${value}.label`) })}
      foot={code ? t("thinking.footCode") : t("thinking.foot")}
      onPick={(l) => set(code ? "code" : "chat", l)}
      choices={(code ? (["low", "high", "xhigh"] as const) : (["off", "low", "high", "xhigh"] as const)).map((l) => ({
        id: l as Level,
        icon: l === "off" ? Zap : Brain,
        label: t(`thinking.levels.${l}.label`),
        tip: t(`thinking.levels.${l}.tip`),
      }))}
    />
  );
}
