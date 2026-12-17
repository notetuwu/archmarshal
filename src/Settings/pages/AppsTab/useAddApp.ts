// Settings → Apps, adding one: an address checked, or the apps found running on this computer, and what the person
// gives the one found. Kept by the tab, so it stays while the list is looked at.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Manifest } from "../../../../shared/protocol";
import type { AppEntry } from "../../../../shared/types";
import { api, post } from "../../../api";
import type { Check } from "./words";

interface Args {
  entries: AppEntry[];
  save: (next: AppEntry[], done?: string) => void;
  setNote: (s: string) => void;
  /** Back to the list, once one was added. */
  done: () => void;
}

export function useAddApp({ entries, save, setNote, done }: Args) {
  const { t } = useTranslation("settings");
  /** Apps found running on this computer that aren't in the list (null: not looked yet). */
  const [around, setAround] = useState<{ url: string; manifest: Manifest }[] | null>(null);
  const [looking, setLooking] = useState(false);
  /** Adding an app that says how it was started: whether the portal should start it from now on. */
  const [startToo, setStartToo] = useState(true);
  const look = async () => {
    setLooking(true);
    setNote("");
    try {
      setAround(await api<{ url: string; manifest: Manifest }[]>("/api/apps/find"));
    } catch (e) {
      setNote((e as Error).message);
    }
    setLooking(false);
  };
  const [address, setAddress] = useState("");
  const [found, setFound] = useState<Check | null>(null);
  const [give, setGive] = useState({ models: false, gmail: false, drive: false, cloud: false });
  const check = async () => {
    setNote("");
    setFound(null);
    try {
      setFound(await post<Check>("/api/apps/check", { url: address }));
      setGive({ models: false, gmail: false, drive: false, cloud: false });
    } catch (e) {
      setNote((e as Error).message);
    }
  };
  const add = () => {
    if (!found?.manifest) return;
    const launch = found.local && startToo ? found.manifest.launch : undefined;
    save(
      [
        ...entries.filter((e) => e.url !== found.url),
        { url: found.url, enabled: true, grants: give, ...(launch ? { start: { ...launch, auto: true } } : {}) },
      ],
      t("apps.note.added", { name: found.manifest.name }),
    );
    setFound(null);
    setAddress("");
    setAround((list) => list && list.filter((x) => x.url !== found.url));
    done();
  };
  return {
    around,
    looking,
    startToo,
    setStartToo,
    address,
    setAddress,
    found,
    setFound,
    give,
    setGive,
    look,
    check,
    add,
  };
}
export type AddApp = ReturnType<typeof useAddApp>;
