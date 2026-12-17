// A project file in the artifact panel, drawn by the chat (which knows the project).
import type { PanelShow, ProjectFile } from "./host";
import { baseOf } from "./names";
import { ArtifactPanel } from "./ArtifactPanel";

/** A project file in the panel (drawn by the chat, which knows the project). `zipName` names the download of all
 *  the files; `show` is what the chat asks to be shown of the file; `onPreviewed` hears which page is looked at. */
export function FilePanel({
  file,
  files,
  zipName,
  show,
  onFile,
  onPreviewed,
  onClose,
}: {
  file: ProjectFile;
  files: ProjectFile[];
  zipName: string;
  show: PanelShow | null;
  onFile: (id: string) => void;
  onPreviewed: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <ArtifactPanel
      title={file.name}
      lang={file.lang}
      text={file.text}
      writing={file.writing}
      saveAs={baseOf(file.name)}
      onClose={onClose}
      project={{ id: file.id, files, open: onFile, zipName, show, onPreviewed }}
    />
  );
}
