// The page's side of the settings a chat may read and change for the person (shared/own-settings/; the tools are in
// server/own/settings/ and models.ts). The settings this browser keeps are sent with each turn (`browserSettings`,
// in the body ChatView sends), so the chat can read them; and a change the person allowed comes back as a "setting"
// event of that chat's turn, which `settingFromChat` carries out here: one the browser keeps is set through its own
// store (so every part of the page follows at once, as when it's changed in Settings), one kept on the server is read
// again (the App's settings, the editor's suggestions, reading aloud), and "chat.model" switches the chat's model menu.
// No connection of its own: the turn's stream is the one the chat already reads.
import type { ChatEvent } from "../shared/types";
import { chatAlerts, setChatAlerts, type ChatAlerts } from "./chatAlerts";
import { kept } from "./code/files";
import { setSuggestOn, suggestOn } from "./Suggest";
import { mannerName, ownInUse, pickManner, setOwnWords, setTalkPrefs, talkPrefs } from "./voice/Talk";
import { speechState } from "./voice/speak";
import { setCodeTheme } from "./code/ext/codeTheme/store";
import { reloadSuggest } from "./code/ext/inlineAi/store";
import { setAutoSave } from "./code/autosave";
import { setCrumbsShown } from "./code/Breadcrumbs";
import { setGitPrefs } from "./code/git-prefs";
import { currentLanguage, setLanguage } from "./i18n";
import { isLanguage } from "../shared/languages";

/** What each browser-kept setting is now, by its id in the table. (The editor's stores are read from the browser's
 *  memory as they keep it, so the editor needn't be loaded for this.) */
export function browserSettings(): Record<string, unknown> {
  const save = kept.get<{ mode?: string; delay?: number; format?: boolean } | null>("code-autosave", null);
  const git = kept.get<{ blame?: boolean; reviewModel?: string } | null>("code-git-prefs", null);
  const theme = kept.get<{ id?: string; surface?: boolean } | null>("code-theme", null);
  return {
    "chat.suggestNext": suggestOn(),
    "chat.alerts": chatAlerts(),
    "talk.model": talkPrefs().model,
    "talk.listenAlways": talkPrefs().always,
    "talk.deafWhileSpeaking": talkPrefs().deaf,
    "talk.manner": mannerName(talkPrefs()),
    "talk.callMe": talkPrefs().address,
    "talk.mannerWords": ownInUse(talkPrefs())?.text ?? "",
    "talk.ownManners": talkPrefs()
      .own.map((m) => m.name.replace(/;/g, ","))
      .join("; "),
    "talk.tidy": talkPrefs().tidy,
    "talk.wait": talkPrefs().wait,
    "talk.replies": talkPrefs().replies,
    "editor.save": save?.mode === "delay" || save?.mode === "leave" ? save.mode : "off",
    "editor.saveDelay": Math.max(200, Math.min(60000, Number(save?.delay) || 1000)) / 1000,
    "editor.formatOnSave": save?.format === true,
    "editor.breadcrumbs": kept.get<boolean>("code-breadcrumbs", true) !== false,
    "editor.blame": git?.blame !== false,
    "editor.reviewModel": typeof git?.reviewModel === "string" ? git.reviewModel : "",
    "editor.codeTheme": typeof theme?.id === "string" ? theme.id : "",
    "editor.codeThemeBackground": theme?.surface !== false,
    "app.language": currentLanguage(),
  };
}

const listeners = new Set<() => void>();
/** Something kept on the server was changed by a chat: the App reads its settings again. */
export function onServerSettings(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

/** The page changed one itself, somewhere the App's own settings aren't at hand. */
export const serverSettingsChanged = () => {
  for (const f of listeners) f();
};

/** Carries out a "setting" event of a chat's turn. `onModel`: how this chat's model menu is set. */
export function settingFromChat(ev: Extract<ChatEvent, { type: "setting" }>, onModel: (id: string) => void) {
  const v = ev.value;
  if (ev.server) {
    if (ev.id.startsWith("editor.suggest")) void reloadSuggest();
    else if (ev.id.startsWith("speech.")) void speechState(true);
    for (const f of listeners) f();
    return;
  }
  switch (ev.id) {
    case "chat.model":
      if (typeof v === "string" && v) onModel(v);
      break;
    case "chat.suggestNext":
      if (typeof v === "boolean") setSuggestOn(v);
      break;
    case "chat.alerts":
      if (v === "off" || v === "app" || v === "desktop") setChatAlerts(v as ChatAlerts);
      break;
    case "talk.model":
      if (typeof v === "string") setTalkPrefs({ model: v });
      break;
    case "talk.listenAlways":
      if (typeof v === "boolean") setTalkPrefs({ always: v });
      break;
    case "talk.deafWhileSpeaking":
      if (typeof v === "boolean") setTalkPrefs({ deaf: v });
      break;
    case "talk.manner":
      if (typeof v === "string") pickManner(v);
      break;
    case "talk.callMe":
      if (typeof v === "string") setTalkPrefs({ address: v });
      break;
    case "talk.mannerWords":
      if (typeof v === "string") setOwnWords(v);
      break;
    case "talk.tidy":
      if (typeof v === "boolean") setTalkPrefs({ tidy: v });
      break;
    case "talk.wait":
      if (v === "quick" || v === "normal" || v === "patient") setTalkPrefs({ wait: v });
      break;
    case "talk.replies":
      if (v === "always" || v === "needed" || v === "rarely") setTalkPrefs({ replies: v });
      break;
    case "editor.save":
      if (v === "off" || v === "delay" || v === "leave") setAutoSave({ mode: v });
      break;
    case "editor.saveDelay":
      if (typeof v === "number") setAutoSave({ delay: Math.round(v * 1000) });
      break;
    case "editor.formatOnSave":
      if (typeof v === "boolean") setAutoSave({ format: v });
      break;
    case "editor.breadcrumbs":
      if (typeof v === "boolean") setCrumbsShown(v);
      break;
    case "editor.blame":
      if (typeof v === "boolean") setGitPrefs({ blame: v });
      break;
    case "editor.reviewModel":
      if (typeof v === "string") setGitPrefs({ reviewModel: v });
      break;
    case "editor.codeTheme":
      if (typeof v === "string") setCodeTheme({ id: v });
      break;
    case "editor.codeThemeBackground":
      if (typeof v === "boolean") setCodeTheme({ surface: v });
      break;
    case "app.language":
      if (isLanguage(v)) void setLanguage(v);
      break;
  }
}
