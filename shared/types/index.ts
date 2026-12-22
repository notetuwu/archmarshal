// Types used by both the server and the page. (What apps speak is in protocol.ts.)
// settings.ts: settings and what they hold; models.ts: models and apps as the page sees them; parts.ts: the parts of
// a message; chat.ts: chats, messages and a turn's events.
export { CLOUD_IDS, STRATA_EFFORTS } from "./settings";
export type {
  AppEntry,
  CloudId,
  GoogleStatus,
  KeyView,
  Provider,
  Server,
  ServerView,
  Settings,
  SettingsView,
  SidePart,
  SideSettings,
  Source,
  StartSettings,
  StrataEffort,
} from "./settings";
export type { AppInfo, AppJob, DriveApp, ModelInfo, ModelList } from "./models";
export type { ContextPart, ContextUse, Focus, GoPlace, Made, Part, Picture, Research, WebSource, Where } from "./parts";
export type { ActionRef, ActionResult, Chat, ChatEvent, ChatMessage, ChatSummary, ModelMessage } from "./chat";
