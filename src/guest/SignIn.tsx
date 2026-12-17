// The guest page's sign-in card: a code mailed to a device that had access before, or the word that an invite link
// is needed.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { post } from "../api";
import { Mark } from "../Mark";

/** Not signed in. A device that had access before gets a code at that address; any other is told it needs an invite
 *  link, and has nothing to ask for here (server/share/guest/ refuses it as well). */
export function SignIn({ email, onIn }: { email: string; onIn: () => void }) {
  const { t } = useTranslation("share");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"send" | "code">("send");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (step === "send") {
        await post("/request-code", {});
        setStep("code");
      } else {
        await post("/verify-code", { code: code.trim() });
        onIn();
      }
    } catch (x) {
      setError((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (!email)
    return (
      <div className="gs-sign">
        <div className="gs-card">
          <div className="gs-brand">
            <Mark />
            <b>Archmarshal</b>
          </div>
          <h1>{t("guest.inviteTitle")}</h1>
          <p>{t("guest.inviteLead")}</p>
        </div>
      </div>
    );
  return (
    <div className="gs-sign">
      <form className="gs-card" onSubmit={submit}>
        <div className="gs-brand">
          <Mark />
          <b>Archmarshal</b>
        </div>
        <h1>{t("guest.title")}</h1>
        {step === "send" ? (
          <p>{t("guest.lead", { email })}</p>
        ) : (
          <>
            <p>{t("guest.codeLead", { email })}</p>
            <input
              className="gs-code"
              required
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="······"
              aria-label={t("guest.code")}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </>
        )}
        {error && <p className="gs-err">{error}</p>}
        <button type="submit" className="btn primary" disabled={busy}>
          {step === "send" ? t("guest.send") : t("guest.open")}
        </button>
        {step === "code" && (
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setStep("send");
              setCode("");
              setError("");
            }}
          >
            {t("guest.again")}
          </button>
        )}
      </form>
    </div>
  );
}
