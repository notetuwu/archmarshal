// The page someone a Drive folder is shared with opens (guest.html, served by the share server, server/share/guest/):
// Archmarshal's own Drive, with the owner's theme and background picture, limited to what's shared with them
// (src/drive/guest.ts). An invite link shows a button that signs in; once that has run out, a card to
// sign in again with a code mailed to them. Someone who never had access is only told they need an invite link.
import { createRoot } from "react-dom/client";
import "./styles.css";
import type { Theme } from "../shared/theme";
import { api } from "./api";
import { DriveView } from "./drive/DriveView";
import { setGuest } from "./drive/guest";
import { startI18n } from "./i18n";
import { PictureViewer } from "./PictureView";
import { startTooltips } from "./tooltip";
import { applyTheme, Wall } from "./guest/Wall";
import { SignIn } from "./guest/SignIn";
import { AppLinkPage, Invite } from "./guest/LinkCards";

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
