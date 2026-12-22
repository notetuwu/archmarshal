// The field for the link of a folder somebody shared from their Archmarshal (made in their Drive, "Copy link for
// apps…"; server/src/drive/remote.rs): added as a drive. In Drive's own dialog and at the first start.
import { Link } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { DriveInfo } from "../../shared/drive";
import { send } from "./api";

export function LinkField({ onAdded, onFail }: { onAdded: (d: DriveInfo) => void; onFail: (e: unknown) => void }) {
  const { t } = useTranslation("drive");
  const [link, setLink] = useState(""),
    [busy, setBusy] = useState(false);
  const add = () => {
    setBusy(true);
    send<DriveInfo>("/drives/shared", { link })
      .then((d) => {
        setLink("");
        onAdded(d);
      }, onFail)
      .finally(() => setBusy(false));
  };
  return (
    <form
      className="dv-link"
      onSubmit={(e) => {
        e.preventDefault();
        if (link.trim() && !busy) add();
      }}
    >
      <input
        value={link}
        placeholder="https://…/app#…"
        aria-label={t("settings.link")}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => setLink(e.target.value)}
      />
      <button className="btn" disabled={!link.trim() || busy}>
        <Link /> {t(busy ? "settings.adding" : "settings.addShared")}
      </button>
    </form>
  );
}
