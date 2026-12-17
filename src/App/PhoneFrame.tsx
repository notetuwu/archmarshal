// A phone: its own page (phone/Phone.tsx), with the same chat, Mail and Settings as the frame on a computer.
import type { SettingsView } from "../../shared/types";
import { api } from "../api";
import { PhoneShell } from "../phone/Phone";
import { Projects } from "../projects/runs";
import { MainChat } from "./chats";
import { MailPane } from "./MailPane";
import { SettingsDialog } from "./SettingsDialog";
import { Wall } from "./Wall";
import type { Frame } from "./useFrame";

export function PhoneFrame({ f, settings }: { f: Frame; settings: SettingsView }) {
  const { mail, phoneTab, projects } = f;
  return (
    <Projects.Provider value={projects.pj}>
      <Wall theme={settings.theme} />
      <PhoneShell
        brand={settings.theme.brand}
        chats={f.chats}
        chatId={f.chat.chatId}
        tab={phoneTab}
        onTab={(tab) => {
          f.setPhoneTab(tab);
          if (tab === "mail") mail.setMailOpened(true);
        }}
        onChat={(id) => {
          f.chat.showChat(id);
          f.setView({ kind: "chat", id });
        }}
        onSettings={() => f.openSettings()}
        onRename={f.renameChat}
        onDelete={async (id) => {
          await api(`/api/chats/${id}`, { method: "DELETE" }).catch(() => {});
          f.refreshChats();
          projects.pj.refresh();
        }}
        chat={<MainChat f={f} settings={settings} hidden={false} />}
        overlay={<SettingsDialog f={f} settings={settings} />}
        model={f.models.models.find((m) => m.id === f.activeModel)}
        ring={f.ring}
        hasMail={mail.hasMail}
        mailUnread={mail.mailUnread}
        mail={
          mail.hasMail && (mail.mailOpened || phoneTab === "mail") ? (
            <MailPane f={f} settings={settings} hidden={phoneTab !== "mail"} />
          ) : null
        }
      />
    </Projects.Provider>
  );
}
