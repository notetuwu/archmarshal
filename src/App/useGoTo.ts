// Going where a chat asked to take the person (the "archmarshal-go" event): a project, a chat, an app, Mail, a
// search, Settings or the terminal.
import { useEffect, useState, type MutableRefObject } from "react";
import type { GoPlace } from "../../shared/types";
import type { Place as SettingsPlace, SettingsAt } from "../Settings";
import type { View } from "./types";

export function useGoTo({
  openProject,
  openSettings,
  goRef,
  openAppRef,
  showTerm,
}: {
  openProject: (id: string, chat?: string, file?: string) => void;
  openSettings: (at?: SettingsAt) => void;
  goRef: MutableRefObject<(v: View) => void>;
  openAppRef: MutableRefObject<(id: string, target?: unknown) => void>;
  showTerm: () => void;
}) {
  // A chat the person asked to take them somewhere (server/own/chats/, go_to; ChatView passes it on when it's in
  // sight): a place the server found to be there, so it's simply gone to.
  const [searchQuery, setSearchQuery] = useState<{ q: string; n: number } | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const to = (e as CustomEvent<GoPlace>).detail;
      if (!to || typeof to !== "object") return;
      if (to.kind === "project") openProject(to.id, to.chat, to.file);
      else if (to.kind === "chat") goRef.current({ kind: "chat", id: to.id });
      else if (to.kind === "new-chat") goRef.current({ kind: "chat", id: null });
      else if (to.kind === "app") openAppRef.current(to.id, to.target);
      else if (to.kind === "mail") openAppRef.current("mail");
      else if (to.kind === "search") {
        setSearchQuery((was) => ({ q: to.query || "", n: (was?.n || 0) + 1 }));
        goRef.current({ kind: "search" });
      } else if (to.kind === "settings")
        openSettings({
          place: to.place as SettingsPlace,
          ...(to.local ? { local: to.local as SettingsAt["local"] } : {}),
        });
      else if (to.kind === "terminal") showTerm();
    };
    addEventListener("archmarshal-go", on);
    return () => removeEventListener("archmarshal-go", on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openProject, openSettings]);
  return searchQuery;
}
