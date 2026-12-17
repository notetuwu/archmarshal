// A phone that isn't paired (yet): it opened Archmarshal through the person's own network, and the server lets in only
// paired devices (server/remote.ts). With the code from Settings → Phone in its address (#pair=…) it pairs at once.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoaderCircle, Smartphone } from "lucide-react";
import { Mark } from "../Mark";

export function Pair() {
  const { t } = useTranslation("common");
  const token = /[#&]pair=([\w-]+)/.exec(location.hash)?.[1] || "";
  const [note, setNote] = useState(token ? "" : t("phone.pair.how"));
  useEffect(() => {
    if (!token) return;
    history.replaceState(null, "", location.pathname);
    fetch("/api/remote/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    }).then(
      async (r) => {
        if (r.ok) location.reload();
        else setNote((await r.json().catch(() => null))?.error || t("phone.pair.failed"));
      },
      () => setNote(t("phone.pair.failed")),
    );
  }, [token, t]);
  return (
    <div className="ph-pair">
      <Mark />
      <h1>{t("phone.pair.title")}</h1>
      {note ? (
        <p>{note}</p>
      ) : (
        <p>
          <LoaderCircle className="spin" /> {t("phone.pair.pairing")}
        </p>
      )}
      {note && (
        <p className="muted">
          <Smartphone /> {t("phone.pair.where")}
        </p>
      )}
    </div>
  );
}
