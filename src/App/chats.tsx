// The chat views of the frame: what every one of them is given, and the main chat (kept loaded behind the other
// views, so an answer still being written goes on).
import type { SettingsView } from "../../shared/types";
import { ChatView } from "./views";
import type { Frame } from "./useFrame";

/** What every chat view of the frame is given: the look, the models, the apps and the way to Settings. */
export const chatProps = (f: Frame, settings: SettingsView) => ({
  theme: settings.theme,
  models: f.models,
  model: f.activeModel,
  onModel: f.setModel,
  apps: f.apps,
  onOpenApp: f.frames.openApp,
  onOpenSettings: (at?: Parameters<Frame["openSettings"]>[0]) => f.openSettings(at?.place ? at : undefined),
});

export function MainChat({ f, settings, hidden }: { f: Frame; settings: SettingsView; hidden: boolean }) {
  const { chat, projects } = f;
  return (
    <ChatView
      key={chat.chatKey}
      onRing={f.phone ? f.setRing : undefined}
      hidden={hidden}
      chatId={chat.chatId}
      {...chatProps(f, settings)}
      onChat={(id) => {
        chat.setChatId(id);
        f.setView((v) => (v.kind === "chat" ? { kind: "chat", id } : v));
        f.refreshChats();
      }}
      onChanged={f.refreshChats}
      run={chat.chatId ? projects.pj.runs[chat.chatId] : undefined}
      onCanBeProject={(id) => projects.setCanBeProject(id || "")}
      onProject={(id) => projects.becameProject(id, chat.chatId || undefined)}
      onAppChanged={f.frames.appChanged}
    />
  );
}
