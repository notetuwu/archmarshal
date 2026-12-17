// What lies over Drive's page: the veil while files are dragged over it or go up (with the bar), and the toasts.
import { Check, TriangleAlert, Upload } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Uploading } from "./useUpload";

export interface Toast {
  id: number;
  text: string;
  warn: boolean;
}

/** Over the whole page while files are dragged over it (where they'll go) or uploading (how far along). */
export function DropVeil({ uploading }: { uploading: Uploading | null }) {
  const { t } = useTranslation("drive");
  return (
    <div className="dv-veil">
      <div>
        {uploading ? (
          <>
            <b>{uploading.label}</b>
            <span className="dv-track">
              <i style={{ width: `${Math.round(uploading.frac * 100)}%` }} />
            </span>
          </>
        ) : (
          <>
            <Upload />
            <b>{t("drop.title")}</b>
            <span>{t("drop.into")}</span>
          </>
        )}
      </div>
    </div>
  );
}

export function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="toasts" role="status">
      {toasts.map((x) => (
        <div key={x.id} className={`toast${x.warn ? " warn" : ""}`}>
          {x.warn ? <TriangleAlert /> : <Check />}
          <span>{x.text}</span>
        </div>
      ))}
    </div>
  );
}
