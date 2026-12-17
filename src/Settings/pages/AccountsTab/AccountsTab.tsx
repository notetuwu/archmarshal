// Settings → Accounts: Google, for Gmail in the chat and in the apps opened inside, and Google Drive for the apps
// granted it. The person's own sign-in ID (a free "client" from the Google Cloud Console; GoogleGuide.tsx walks through
// making it and signing in), the accounts connected with it, and whether models over the internet may read mail.
import { useCallback, useEffect, useState } from "react";
import type { AppInfo, GoogleStatus } from "../../../../shared/types";
import { api } from "../../../api";
import { GoogleGuide } from "../GoogleGuide";
import { ClientBox } from "./ClientBox";
import { GoogleAccounts, type Run } from "./GoogleAccounts";

export function AccountsTab({ brand, apps }: { brand: string; apps: AppInfo[] }) {
  const [g, setG] = useState<GoogleStatus | null>(null);
  const [note, setNote] = useState("");
  /** The guide window: the step it opens at ("" where it was left, "signin", "client"); null when closed. */
  const [guide, setGuide] = useState<string | null>(null);
  const load = useCallback(
    () =>
      api<GoogleStatus>("/api/google")
        .then(setG)
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  if (!g) return null;

  const tripRunning = apps.some((a) => a.id === "trip" && a.running);
  const wantsDrive = apps.some((a) => (a.wants || []).includes("drive"));
  /** An app that reads the account's Google Cloud projects was granted it. */
  const wantsCloud = apps.some((a) => a.enabled && (a.wants || []).includes("cloud") && a.grants.cloud);
  const run: Run = async (work, done = "") => {
    setNote("");
    try {
      const s = await work();
      if (s) setG(s);
      else await load();
      setNote(done);
    } catch (e) {
      setNote((e as Error).message);
    }
  };
  return (
    <>
      <GoogleAccounts g={g} apps={apps} wantsDrive={wantsDrive} run={run} setGuide={setGuide} />
      <ClientBox g={g} brand={brand} tripRunning={tripRunning} run={run} setGuide={setGuide} />
      {note && (
        <p className="muted" style={{ marginTop: 12 }}>
          {note}
        </p>
      )}
      {guide !== null && (
        <GoogleGuide
          brand={brand}
          status={g}
          wantsDrive={wantsDrive}
          wantsCloud={wantsCloud}
          at={guide}
          onStatus={setG}
          onClose={() => {
            setGuide(null);
            load();
          }}
        />
      )}
    </>
  );
}
