// Settings → Apps: the apps the chat can use. One is added by the address it runs at: it's asked who it is and what
// it would like from the portal (its manifest, shared/protocol/), and the person decides what it gets. An app runs
// on its own; the portal only talks to it.
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AppEntry, AppInfo, SettingsView } from "../../../../shared/types";
import { api, post, put } from "../../../api";
import { aiOn } from "../../../side";
import { AddTab } from "./AddTab";
import { AppCard } from "./AppCard";
import { Catalog } from "./Catalog";
import { DriveApps } from "./DriveApps";
import { useAddApp } from "./useAddApp";

interface Props {
  brand: string;
  apps: AppInfo[];
  entries: AppEntry[];
  onSaved: (s: SettingsView) => void;
  /** An app came back from a restart: its page, if open, is loaded afresh. */ onRestarted: (id: string) => void;
}

export function AppsTab({ brand, apps: all, entries, onSaved, onRestarted }: Props) {
  const { t } = useTranslation("settings");
  // (The web search and the skills are the chat's.)
  const apps = all.filter((a) => aiOn() || !["web", "skills"].includes(a.id));
  const [tab, setTab] = useState<"have" | "add">("have");
  /** The apps whose details are open (by address): closed, an app is one line. */
  const [open, setOpen] = useState<string[]>([]);
  /** After an install: the settings (the app was added to the list) are read again. */
  const refresh = useCallback(() => {
    api<SettingsView>("/api/settings")
      .then(onSaved)
      .catch(() => {});
  }, [onSaved]);
  const start = async (a: AppInfo) => {
    setRestarting(a.url);
    setNote(t("apps.note.starting", { name: a.name }));
    try {
      const r = await post<{ version: string }>("/api/apps/start", { url: a.url });
      setNote(
        r.version
          ? t("apps.note.runningVersion", { name: a.name, version: r.version })
          : t("apps.note.running", { name: a.name }),
      );
      onRestarted(a.id);
    } catch (e) {
      setNote((e as Error).message);
    }
    setRestarting("");
  };
  const [note, setNote] = useState("");
  const save = async (next: AppEntry[], done = "") => {
    setNote("");
    try {
      onSaved(await put<SettingsView>("/api/settings", { apps: next }));
      setNote(done);
    } catch (e) {
      setNote((e as Error).message);
    }
  };
  /** The app being restarted (its address). */
  const [restarting, setRestarting] = useState("");
  const restart = async (a: AppInfo) => {
    setRestarting(a.url);
    setNote(t("apps.note.restarting", { name: a.name }));
    try {
      const r = await post<{ rebuilt: boolean; version: string }>("/api/apps/restart", { url: a.url });
      setNote(
        r.rebuilt
          ? r.version
            ? t("apps.note.rebuiltVersion", { name: a.name, version: r.version })
            : t("apps.note.rebuilt", { name: a.name })
          : r.version
            ? t("apps.note.restartedVersion", { name: a.name, version: r.version })
            : t("apps.note.restarted", { name: a.name }),
      );
      onRestarted(a.id);
    } catch (e) {
      setNote((e as Error).message);
    }
    setRestarting("");
  };
  const change = (url: string, patch: Partial<AppEntry>) =>
    save(entries.map((e) => (e.url === url ? { ...e, ...patch } : e)));
  const adding = useAddApp({ entries, save, setNote, done: () => setTab("have") });

  return (
    <>
      <div className="tabs">
        <button className={tab === "have" ? "on" : ""} onClick={() => setTab("have")}>
          {t("apps.tabs.have")} <b className="tab-n">{apps.length}</b>
        </button>
        <button className={tab === "add" ? "on" : ""} onClick={() => setTab("add")}>
          {t("apps.tabs.add")}
        </button>
      </div>
      {tab === "have" &&
        apps.map((a) => {
          const key = a.url || a.id,
            isOpen = open.includes(key);
          return (
            <AppCard
              key={key}
              a={a}
              entry={entries.find((e) => e.url === a.url)}
              entries={entries}
              brand={brand}
              isOpen={isOpen}
              onFold={() => setOpen((all) => (isOpen ? all.filter((x) => x !== key) : [...all, key]))}
              restarting={restarting}
              start={start}
              restart={restart}
              change={change}
              save={save}
            />
          );
        })}

      {tab === "add" && (
        <>
          <h2>{t("apps.drive.title")}</h2>
          <DriveApps onChanged={refresh} />
          <AddTab adding={adding} brand={brand} />
          {aiOn() && <Catalog brand={brand} onChanged={refresh} />}
        </>
      )}
      {note && (
        <p className="muted" style={{ marginTop: 12 }}>
          {note}
        </p>
      )}
    </>
  );
}
