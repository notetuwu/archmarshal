// The page someone a Drive folder is shared with opens (guest.html, served by the share server, server/share/guest.ts):
// Archmarshal's own Drive, with the owner's theme and background picture, limited to what's shared with them
// (src/drive/guest.ts). An invite link shows a button that signs in; once that has run out, a card to
// sign in again with a code mailed to them. Someone who never had access is only told they need an invite link.
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import "./styles.css";
import { themeVars, WALL_POS_CSS, type Theme } from "../shared/theme";
import { api, post } from "./api";
import { DriveView } from "./drive/DriveView";
import { setGuest } from "./drive/guest";
import { startI18n } from "./i18n";
import { Mark } from "./Mark";
import { PictureViewer } from "./PictureView";
import { startTooltips } from "./tooltip";

function applyTheme(t: Theme) {
  const vars = themeVars(t),
    root = document.documentElement;
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.dataset.scheme = t.scheme;
  root.style.background = vars["--bg-solid"];
}

/** The owner's background picture, as Archmarshal shows it. */
function Wall({ theme }: { theme: Theme | null }) {
  if (!theme) return null;
  const wp = theme.wallpaper,
    url = (theme.scheme === "dark" ? wp.dark : wp.light) || "";
  if (!url) return null;
  return (
    <div
      className="wall"
      aria-hidden="true"
      style={{
        backgroundImage: `url("${url}")`,
        backgroundSize: wp.fit === "tile" ? "auto" : wp.fit,
        backgroundRepeat: wp.fit === "tile" ? "repeat" : "no-repeat",
        backgroundPosition: WALL_POS_CSS[wp.pos],
        ...(wp.blur ? { filter: `blur(${wp.blur}px)`, inset: "-40px" } : {}),
      }}
    />
  );
}

/** Not signed in. A device that had access before gets a code at that address; any other is told it needs an invite
 *  link, and has nothing to ask for here (server/share/guest.ts refuses it as well). */
function SignIn({ email, onIn }: { email: string; onIn: () => void }) {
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

/** An invite link, opened: one button that takes it up. The link works once, and the programs it's sent through open it
 *  themselves to show a preview: only a person presses the button (server/share/guest.ts). */
function Invite({ url, known }: { url: string; known: boolean }) {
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
function AppLinkPage() {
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

function Guest({ theme, signedIn, known }: { theme: Theme | null; signedIn: boolean; known: string }) {
  const invite = location.pathname.startsWith("/inv/") ? location.pathname : "";
  return (
    <>
      <Wall theme={theme} />
      {location.pathname === "/app" ? (
        <AppLinkPage />
      ) : invite ? (
        <Invite url={invite} known={signedIn || !!known} />
      ) : signedIn ? (
        <div className="gs-app">
          <DriveView hidden={false} />
        </div>
      ) : (
        <SignIn email={known} onIn={() => location.reload()} />
      )}
      <PictureViewer />
    </>
  );
}

startTooltips();
if (location.pathname === "/app" && location.hash) history.replaceState(null, "", "/app");
startI18n()
  .catch((e) => console.error("[i18n]", e))
  .finally(async () => {
    const theme = await api<{ theme: Theme }>("/api/theme").then(
      (r) => {
        applyTheme(r.theme);
        return r.theme;
      },
      () => null,
    );
    const me = await api<{ email: string }>("/api/me").catch(() => null);
    const known = me
      ? ""
      : await api<{ email: string | null }>("/api/known").then(
          (r) => r.email || "",
          () => "",
        );
    if (me)
      setGuest(me.email, () => {
        void fetch("/sign-out", { method: "POST" }).finally(() => location.reload());
      });
    createRoot(document.getElementById("root")!).render(<Guest theme={theme} signedIn={!!me} known={known} />);
  });
