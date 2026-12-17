// What a card's host gives it (the chat), and what a button does when it needs no call to the app.
import type { Action } from "../../shared/protocol";
import type { AppInfo, Focus } from "../../shared/types";

export interface CardHost {
  chatId: string;
  partId: string;
  model: string;
  /** The app the card is from (undefined when it's no longer added). */
  app?: AppInfo;
  onOpenApp: (id: string, target?: unknown) => void;
  onFocus: (focus: Focus) => void;
  onSay: (text: string) => void;
  /** A button changed something in the app: its page, if open, should read its data again. */
  onAppChanged: (id: string) => void;
}

/** What a button does when it needs no call to the app: show the app's page, pin something as what the chat is about,
 *  say something as the person, or download. True when it was one of these. (Also used by the notice above the
 *  message box, SkillNotice.tsx, so its buttons do exactly what a card's do.) */
export function act(
  a: Action,
  on: { appId: string; proxy?: string; title: string; host: Pick<CardHost, "onOpenApp" | "onFocus" | "onSay"> },
): boolean {
  if (a.do === "open") on.host.onOpenApp(on.appId, a.target);
  else if (a.do === "ask")
    on.host.onFocus({ app: on.appId, label: String(a.focus?.label || on.title), value: a.focus?.value });
  else if (a.do === "say") on.host.onSay(String(a.text || ""));
  else if (a.do === "download") {
    if (on.proxy && String(a.path || "").startsWith("/")) window.location.href = on.proxy + a.path;
  } else return false;
  return true;
}
