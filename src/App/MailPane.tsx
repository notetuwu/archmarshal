// Mail as the frame shows it (loaded when first opened), with the small chat beside it.
import { Suspense } from "react";
import type { SettingsView } from "../../shared/types";
import { setAppView } from "../appViews";
import { ChatView, MailView } from "./views";
import { chatProps } from "./chats";
import type { Frame } from "./useFrame";

export function MailPane({ f, settings, hidden }: { f: Frame; settings: SettingsView; hidden: boolean }) {
  return (
    <Suspense fallback={null}>
      <MailView
        hidden={hidden}
        phone={f.phone}
        target={f.mail.mailTarget}
        models={f.models}
        model={f.activeModel}
        onModel={f.setModel}
        scheme={settings.theme.scheme}
        unread={f.mail.mailUnread}
        onSettings={() => f.openSettings({ place: "accounts" })}
        onView={(view) => setAppView("mail", view)}
        chat={(side, key, hidden) => (
          <ChatView
            key={`side-${key}`}
            hidden={hidden}
            chatId={null}
            {...chatProps(f, settings)}
            side={side}
            onChat={f.refreshChats}
            onChanged={f.refreshChats}
            onAppChanged={() => {}}
          />
        )}
      />
    </Suspense>
  );
}
