// The guest page's other cards: an invite link opened (one button takes it up), and a link for apps opened in a
// browser.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { post } from "../api";
import { Mark } from "../Mark";

/** An invite link, opened: one button that takes it up. The link works once, and the programs it's sent through open it
 *  themselves to show a preview: only a person presses the button (server/share/guest/). */
export function Invite({ url, known }: { url: string; known: boolean }) {
  const { t } = useTranslation("share");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const open = async () => {
    setBusy(true);
    setError("");
    // (Used already, by this same device: it's let in, or may ask for a code, without it.)
    try {
      await post(url, {});
      location.replace("/");
    } catch (x) {
      if (known) location.replace("/");
      else {
        setError((x as Error).message);
        setBusy(false);
      }
    }
  };
  return (
    <div className="gs-sign">
      <div className="gs-card">
        <div className="gs-brand">
          <Mark />
          <b>Archmarshal</b>
        </div>
        <h1>{t("guest.invitedTitle")}</h1>
        <p>{t("guest.invitedLead")}</p>
        {error && <p className="gs-err">{error}</p>}
        <button type="button" className="btn primary" disabled={busy} onClick={open}>
          {t("guest.open")}
        </button>
      </div>
    </div>
  );
}

/** A link for apps opened in a browser (/app#<token>): it's for a program, not for a person. The token after the # was
 *  never sent; it's taken out of the address bar and the history here too. */
export function AppLinkPage() {
  const { t } = useTranslation("share");
  return (
    <div className="gs-sign">
      <div className="gs-card">
        <div className="gs-brand">
          <Mark />
          <b>Archmarshal</b>
        </div>
        <h1>{t("applink.openedTitle")}</h1>
        <p>{t("applink.openedLead")}</p>
      </div>
    </div>
  );
}
