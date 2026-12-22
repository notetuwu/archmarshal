// The terminals kept in the left bar: their heading (the + keeps another) and the list. They stand under the projects
// and chats, outside what scrolls, so a long list of chats never hides them.
import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { Terminal } from "lucide-react";
import { SavedList } from "../term/Saved";
import { Group } from "./Group";

export function TermsSection({ onNew, ...list }: ComponentProps<typeof SavedList> & { onNew: () => void }) {
  const { t } = useTranslation("common");
  return (
    <Group
      id="terminals"
      icon={Terminal}
      name={t("sidebar.terminals")}
      add={{ title: t("sidebar.addTerminalTip"), run: onNew }}
      empty={!list.saved.length}
    >
      <SavedList {...list} />
    </Group>
  );
}
