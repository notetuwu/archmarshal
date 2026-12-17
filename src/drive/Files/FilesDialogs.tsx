// The file list's dialogs: a new folder's name, a link for apps, sharing, and a folder's colour. useFileDialogs keeps
// which one is open (the menus open them).
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { folderColourDel, folderColourPut, q as onDrive, send } from "../api";
import { AppLinkDialog } from "../AppLinkDialog";
import { ColourDialog } from "../ColourDialog";
import { useDrive } from "../context";
import { ManageDialog } from "../ManageDialog";
import { NameDialog } from "../NameDialog";
import { FOLDER_DEFAULT } from "./prefs";

export type FileDialogs = ReturnType<typeof useFileDialogs>;

export function useFileDialogs() {
  const [askFolder, setAskFolder] = useState(false);
  const [manage, setManage] = useState<{ rel: string; name: string; dir: boolean } | null>(null);
  // (A link for apps to a folder: the owner's, or a guest's as them, AppLinkDialog.)
  const [appLink, setAppLink] = useState<{ rel: string; name: string } | null>(null);
  const [colouring, setColouring] = useState<string | null>(null);
  return { askFolder, setAskFolder, manage, setManage, appLink, setAppLink, colouring, setColouring };
}

/** `colours`: the folders' colours (the colour dialog starts at one's own), changed here when one is picked. */
export function FilesDialogs({
  dialogs,
  colours,
  setColours,
  fail,
}: {
  dialogs: FileDialogs;
  colours: Record<string, string>;
  setColours: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  fail: (e: unknown) => void;
}) {
  const { t } = useTranslation("drive");
  const { sel, changed } = useDrive();
  const { askFolder, setAskFolder, manage, setManage, appLink, setAppLink, colouring, setColouring } = dialogs;
  return (
    <>
      {askFolder && (
        <NameDialog
          title={t("dialog.newFolder")}
          label={t("dialog.folderName")}
          placeholder={t("dialog.folderPlaceholder")}
          submit={t("dialog.create")}
          onClose={() => setAskFolder(false)}
          onDone={(name) => send(`/mkdir${onDrive(sel.drive)}`, { dir: sel.rel, name }).then(changed, fail)}
        />
      )}
      {appLink && (
        <AppLinkDialog drive={sel.drive} rel={appLink.rel} name={appLink.name} onClose={() => setAppLink(null)} />
      )}
      {manage && (
        <ManageDialog
          drive={sel.drive}
          rel={manage.rel}
          name={manage.name}
          dir={manage.dir}
          onClose={() => setManage(null)}
          onChange={changed}
        />
      )}
      {colouring !== null && (
        <ColourDialog
          title={t("dialog.colourFolder")}
          initial={colours[colouring] || FOLDER_DEFAULT}
          allowClear
          onClose={() => setColouring(null)}
          onDone={(c) =>
            (c === null
              ? folderColourDel(sel.drive, colouring).then(() =>
                  setColours((p) => {
                    const n = { ...p };
                    delete n[colouring];
                    return n;
                  }),
                )
              : folderColourPut(sel.drive, colouring, c).then(() => setColours((p) => ({ ...p, [colouring]: c })))
            ).catch(fail)
          }
        />
      )}
    </>
  );
}
