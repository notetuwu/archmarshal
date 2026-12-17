// A thing's name in the file list, or — while it's renamed — the field in its place (the name without its ending
// selected; Enter or leaving it renames, Escape doesn't).
import type { DriveEntry } from "../../../shared/drive";
import type { FileActions } from "./useFileActions";

export function EntryName({ e, act }: { e: DriveEntry; act: FileActions }) {
  const { renaming, renameTo, setRenameTo, setRenaming, doRename } = act;
  return renaming === e.name ? (
    <input
      className="dv-rename"
      autoFocus
      value={renameTo}
      onChange={(ev) => setRenameTo(ev.target.value)}
      onClick={(ev) => ev.stopPropagation()}
      onFocus={(ev) => {
        const dot = e.dir ? -1 : ev.target.value.lastIndexOf(".");
        ev.target.setSelectionRange(0, dot > 0 ? dot : ev.target.value.length);
      }}
      onKeyDown={(ev) => {
        ev.stopPropagation();
        if (ev.key === "Enter") doRename(e.name);
        if (ev.key === "Escape") setRenaming(null);
      }}
      onBlur={() => doRename(e.name)}
    />
  ) : (
    <span className="dv-name">{e.name}</span>
  );
}
