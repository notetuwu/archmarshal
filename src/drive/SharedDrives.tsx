// Adding drives, the ones other people shared from their own Archmarshal: those there are, and the field for a link.
import { HardDrive, Pencil, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { DriveInfo } from "../../shared/drive";
import { del } from "./api";
import { useDrive } from "./context";
import { LinkField } from "./LinkField";

export function SharedDrives({ onRename }: { onRename: (d: DriveInfo) => void }) {
  const { t } = useTranslation("drive");
  const { state, refresh, toast, go } = useDrive();
  const fail = (e: unknown) => toast((e as Error).message, true);
  return (
    <>
      <h4 className="dv-set-h">{t("guest.shared")}</h4>
      <div className="box dv-set-list">
        {state.drives
          .filter((d) => d.shared)
          .map((d) => (
            <div key={d.id} className="dv-set-row">
              <HardDrive style={{ color: d.color }} />
              <span className="dv-set-name">
                <b>{d.name}</b>
                <small>{d.path}</small>
              </span>
              <button
                type="button"
                className="icon-btn"
                title={t("settings.renameTip", { name: d.name })}
                onClick={() => onRename(d)}
              >
                <Pencil />
              </button>
              <button
                type="button"
                className="icon-btn"
                title={t("settings.removeSharedTip", { name: d.name })}
                onClick={() => void del(`/drives?id=${encodeURIComponent(d.id)}`).then(refresh, fail)}
              >
                <Trash2 />
              </button>
            </div>
          ))}
        <LinkField
          onFail={fail}
          onAdded={(d) => {
            refresh();
            go({ drive: d.id, rel: "" });
            toast(t("settings.added"));
          }}
        />
        <p className="muted small">{t("settings.linkAbout")}</p>
      </div>
    </>
  );
}
