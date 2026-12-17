// The terminal drawer's side of the frame: whether it's open, the terminals kept in the left bar, the sessions
// running, the folder a new one starts in, and the dialog for keeping one.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SavedTerm, TermInfo } from "../../shared/term";
import { askConfirm } from "../Ask";
import { api } from "../api";
import type { Tab } from "../term/Term";
import type { View } from "./types";

export function useTerminals(view: View, chatId: string | null, projectFolder: string) {
  const { t } = useTranslation("common");
  // The terminal drawer at the bottom of the page (server/term/ keeps the sessions): whether it's open (remembered),
  // what the sidebar asked to bring to the front, the terminals kept in the sidebar, the sessions running (their dots),
  // and the dialog for keeping one.
  const [termOpen, setTermOpen] = useState(() => localStorage.getItem("term-open") === "1");
  const [termFocus, setTermFocus] = useState<{ id: string; n: number } | null>(null);
  const [termSaved, setTermSaved] = useState<SavedTerm[]>([]);
  const [termSessions, setTermSessions] = useState<TermInfo[]>([]);
  /** Which saved terminals keep a password (their ids — never the passwords). */
  const [termSecrets, setTermSecrets] = useState<string[]>([]);
  const [savedDlg, setSavedDlg] = useState<{ entry?: SavedTerm; tab?: Tab } | null>(null);
  const toggleTerm = useCallback(
    () =>
      setTermOpen((o) => {
        localStorage.setItem("term-open", o ? "0" : "1");
        return !o;
      }),
    [],
  );
  const foldTerm = () => {
    setTermOpen(false);
    localStorage.setItem("term-open", "0");
  };
  /** The drawer opens (and stays open on the next start). */
  const showTerm = () => {
    setTermOpen(true);
    localStorage.setItem("term-open", "1");
  };
  /** A saved terminal from the sidebar: its session brought to the front, or started, in the drawer. */
  const openSavedTerm = (t: SavedTerm) => {
    setTermFocus((was) => ({ id: t.id, n: (was?.n || 0) + 1 }));
    if (!termOpen) showTerm();
  };
  const removeSavedTerm = async (s: SavedTerm) => {
    if (
      !(await askConfirm({
        ask: t("app.removeTerminalConfirm", { name: s.name }),
        ok: t("actions.remove"),
        danger: true,
      }))
    )
      return;
    await api(`/api/term/saved/${s.id}`, { method: "DELETE" }).catch(() => {});
    setTermSaved((list) => list.filter((e) => e.id !== s.id));
    setTermSecrets((ids) => ids.filter((x) => x !== s.id));
  };
  // The kept terminals, their passwords' ids, and the running sessions, looked at now and then (the sidebar's dots,
  // and what a reload finds).
  useEffect(() => {
    const poll = () => {
      api<{ saved: SavedTerm[] }>("/api/term/saved")
        .then((r) => setTermSaved(r.saved))
        .catch(() => {});
      api<{ sessions: TermInfo[] }>("/api/term")
        .then((r) => setTermSessions(r.sessions))
        .catch(() => {});
      api<{ ids: string[] }>("/api/term/secrets")
        .then((r) => setTermSecrets(r.ids))
        .catch(() => {});
    };
    poll();
    const t = setInterval(poll, 5000);
    return () => clearInterval(t);
  }, []);
  // The folder a new terminal starts in: the project's when one is shown, the open chat's when it works in a folder.
  const [chatFolder, setChatFolder] = useState("");
  useEffect(() => {
    if (view.kind !== "chat" || !chatId) {
      setChatFolder("");
      return;
    }
    let on = true;
    api<{ code?: { folder: string } }>(`/api/chats/${chatId}`)
      .then((c) => {
        if (on) setChatFolder(c.code?.folder || "");
      })
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [view.kind, chatId]);
  const termFolder = view.kind === "project" ? projectFolder : chatFolder;
  const liveTerms = useMemo(
    () => Object.fromEntries(termSessions.filter((s) => s.savedId && s.alive).map((s) => [s.savedId!, true])),
    [termSessions],
  );
  return {
    termOpen,
    toggleTerm,
    foldTerm,
    showTerm,
    openSavedTerm,
    removeSavedTerm,
    termFocus,
    termSaved,
    setTermSaved,
    termSessions,
    termSecrets,
    setTermSecrets,
    savedDlg,
    setSavedDlg,
    termFolder,
    liveTerms,
  };
}
