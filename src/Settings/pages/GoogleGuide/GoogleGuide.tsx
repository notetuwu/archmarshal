// Connecting Google, one step per screen, in a window over Settings → Accounts: each person uses their own free app
// ("client") at Google, so the steps make it, paste its ID and secret here, and sign in. It first asks how much help
// is wanted: guided, for a first time (one thing per screen: what the page is, why it's needed, what to press), or a
// short checklist for people who know the Google Cloud Console. With a client already saved, only what's still needed
// is shown (the APIs, signing in). The way chosen and the step it was on are remembered. This is the trip planner's
// guide (its web/src/settings/connect-wizard.ts and google-steps.ts), moved here.
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { GoogleStatus } from "../../../../shared/types";
import { Trans, useTranslation } from "react-i18next";
import { api, post, put } from "../../../api";
import { MARKS } from "./bits";
import { ClientFields } from "./ClientFields";
import { keep, kept, MODE_KEY, STEP_KEY } from "./kept";
import { ModeChoice } from "./ModeChoice";
import { guideParts } from "./parts";
import { SignInStep } from "./SignInStep";
import { guideSteps } from "./steps";
import { StepScreen } from "./StepScreen";

type Mode = "guided" | "quick";
interface Props {
  brand: string;
  status: GoogleStatus;
  /** An app in the list would use Google Drive: connecting asks for it unless unticked. */
  wantsDrive: boolean;
  /** An app in the list would read the account's Google Cloud projects (a Gemini key's exact limits). */
  wantsCloud: boolean;
  /** The step to open at ("signin" to connect an account, "client" to change the client); "" starts where it was left. */
  at: string;
  onStatus: (s: GoogleStatus) => void;
  onClose: () => void;
}

export function GoogleGuide({ brand, status: s, wantsDrive, wantsCloud, at, onStatus, onClose }: Props) {
  const { t } = useTranslation("settings");
  /** A sentence of the guide, with its markup. */
  const T = (key: string, values?: Record<string, unknown>) => (
    <Trans t={t} i18nKey={key} values={{ brand, ...values }} components={MARKS} />
  );
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const [mode, setMode] = useState<Mode | "">(() =>
    s.clientId || at ? (kept(MODE_KEY) === "quick" ? "quick" : "guided") : "",
  );
  /** Every setup step, although a client is saved (to change it, or to look something up). */
  const [all, setAll] = useState(at === "client");
  const [current, setCurrent] = useState(at || kept(STEP_KEY));
  const [drive, setDrive] = useState(wantsDrive);
  const [cloud, setCloud] = useState(wantsCloud);
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const [note, setNote] = useState("");
  /** The accounts there were when this opened: one more, or one that now has Drive, is what signing in was for. */
  const before = useRef(JSON.stringify(s.accounts));

  // While Google's page is open in the other tab: look until it's done.
  useEffect(() => {
    if (!s.signingIn) return;
    const timer = setInterval(
      () =>
        api<GoogleStatus>("/api/google")
          .then(onStatus)
          .catch(() => {}),
      1500,
    );
    return () => clearInterval(timer);
  }, [s.signingIn, onStatus]);

  const setup = all || !s.clientId;
  const clientFields = (
    <ClientFields id={id} setId={setId} secret={secret} setSecret={setSecret} saved={!!s.clientId} />
  );
  const list = guideParts({ t, T, drive, cloud, clientFields }).filter((p) => setup || !p.setupOnly);

  /** Saves the client typed into the fields; true when there's one to go on with. */
  const saveClient = async () => {
    if (!id.trim() && !secret.trim()) {
      if (s.clientId) return true;
      setNote(t("guide.client.pasteFirst"));
      return false;
    }
    try {
      onStatus(await put<GoogleStatus>("/api/google/client", { id, secret }));
      setId("");
      setSecret("");
      setNote("");
      return true;
    } catch (e) {
      setNote((e as Error).message);
      return false;
    }
  };
  const signIn = async () => {
    setNote("");
    try {
      const { url } = await post<{ url: string }>("/api/google/gmail/signin", { drive, cloud });
      window.open(url, "_blank", "noopener");
      onStatus(await api<GoogleStatus>("/api/google"));
    } catch (e) {
      setNote((e as Error).message);
    }
  };

  const connected = !s.signingIn && JSON.stringify(s.accounts) !== before.current && s.accounts.some((a) => !a.expired);
  const signInBody = (
    <SignInStep
      s={s}
      brand={brand}
      T={T}
      connected={connected}
      drive={drive}
      setDrive={setDrive}
      cloud={cloud}
      setCloud={setCloud}
      signIn={signIn}
    />
  );
  const steps = guideSteps({ t, T, mode, setup, list, saveClient, signIn: signInBody });
  const found = steps.findIndex((x) => x.id === current),
    i = Math.max(0, found);
  const go = (to: string) => {
    setNote("");
    setCurrent(to);
    keep(STEP_KEY, to);
  };
  const close = () => {
    if (connected) keep(STEP_KEY, "");
    onClose();
  };

  return (
    <dialog
      ref={dialog}
      className="wz-dialog"
      onClose={close}
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current?.close();
      }}
    >
      <div className="wz-in">
        <button
          type="button"
          className="icon-btn wz-x"
          title={t("common:actions.close")}
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        {!mode ? (
          <ModeChoice
            brand={brand}
            pick={(m) => {
              setMode(m);
              keep(MODE_KEY, m);
              go("");
            }}
          />
        ) : (
          <StepScreen
            steps={steps}
            i={i}
            note={note}
            go={go}
            toStart={() => {
              setMode("");
              setNote("");
            }}
            canShowAll={!!s.clientId && !all}
            showAll={() => {
              setAll(true);
              go("");
            }}
            connected={connected}
            close={() => dialog.current?.close()}
          />
        )}
      </div>
    </dialog>
  );
}
