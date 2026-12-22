// "Update" on an app that came from a drive (server/src/apps/drive_apps): the click installs the newer version. While
// it does, the apps are read again every second, so the button shows how far it is; then the app's page is loaded afresh.
import { useRef } from "react";
import type { AppInfo } from "../../shared/types";
import { api, post } from "../api";
import { askConfirm } from "../Ask";
import { serverSettingsChanged } from "../ownSettings";

export function useAppUpdate(refreshApps: () => Promise<unknown>, reload: (id: string) => void) {
  const going = useRef(new Set<string>());
  return async (a: AppInfo) => {
    if (going.current.has(a.id)) return;
    going.current.add(a.id);
    try {
      await post("/api/apps/drive/update", { id: a.id });
      for (;;) {
        await refreshApps();
        const now = (await api<AppInfo[]>("/api/apps")).find((x) => x.id === a.id)?.update;
        if (now?.job?.error) throw new Error(now.job.error);
        if (!now?.job) break;
        await new Promise((ok) => setTimeout(ok, 1000));
      }
      serverSettingsChanged(); // (How it's started is among them.)
      reload(a.id);
    } catch (e) {
      void askConfirm({ title: a.name, text: (e as Error).message });
    }
    going.current.delete(a.id);
    void refreshApps();
  };
}
