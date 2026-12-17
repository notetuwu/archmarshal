// Settings → Phone, the paired phones: each with when it was last seen, and Remove.
import { useTranslation } from "react-i18next";
import { Check, Trash2 } from "lucide-react";
import { api } from "../../../api";
import type { Remote } from "./types";

export function PhoneDevices({ devices, look }: { devices: Remote["devices"]; look: () => void }) {
  const { t } = useTranslation("settings");
  return (
    <>
      <h2>{t("phone.devices")}</h2>
      <div className="box">
        <div className="rows">
          {devices.map((d) => (
            <div className="src" key={d.id}>
              <b>{d.name}</b>
              <span className="row end">
                <button
                  className="icon-btn"
                  title={t("phone.removeTip", { name: d.name })}
                  onClick={async () => {
                    await api(`/api/remote/devices/${d.id}`, { method: "DELETE" }).catch(() => {});
                    look();
                  }}
                >
                  <Trash2 />
                </button>
              </span>
              <small>{t("phone.seen", { time: new Date(d.seen).toLocaleString() })}</small>
            </div>
          ))}
          {!devices.length && (
            <div className="src">
              <span className="muted">{t("phone.none")}</span>
            </div>
          )}
        </div>
      </div>
      {devices.length > 0 && (
        <span className="muted small">
          <Check /> {t("phone.removeHint")}
        </span>
      )}
    </>
  );
}
