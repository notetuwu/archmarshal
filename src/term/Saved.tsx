// The terminals saved to the sidebar: opened with a click from anywhere, an SSH session with one click (its password
// asked for in the terminal itself). Made and changed in a dialog of their own; the list is the sidebar's.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Server, Terminal as TerminalIcon, TriangleAlert, X } from "lucide-react";
import type { SavedTerm, ShellInfo } from "../../shared/term";
import { api, post } from "../api";
import { FolderPicker } from "../code/FolderPicker";
import { LocalFields, SshFields } from "./SavedFields";
import type { Tab } from "./types";

export { SavedList } from "./SavedList";

/** Making or changing a saved terminal. `entry`: the one being changed; `tab`: a session in the terminal drawer it
 *  was asked for from (its shell and folder fill in); `hasSecret`: an SSH one with a password already kept. */
export function SavedDialog({
  entry,
  tab,
  hasSecret,
  onSaved,
  onSecrets,
  onClose,
}: {
  entry?: SavedTerm;
  tab?: Tab;
  hasSecret?: boolean;
  onSaved: (list: SavedTerm[]) => void;
  /** The ids of the terminals that keep a password, after a save or a forget. */ onSecrets?: (ids: string[]) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("projects");
  const dialog = useRef<HTMLDialogElement>(null);
  const [shells, setShells] = useState<ShellInfo[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [name, setName] = useState(entry?.name || "");
  const [kind, setKind] = useState<"local" | "ssh">(entry?.kind || (tab?.kind === "ssh" ? "ssh" : "local"));
  const [shell, setShell] = useState(entry?.shell || tab?.shell || "");
  const [folder, setFolder] = useState(entry?.folder || tab?.folder || "");
  const [host, setHost] = useState(entry?.host || "");
  const [user, setUser] = useState(entry?.user || "");
  const [port, setPort] = useState(String(entry?.port ?? 22));
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  useEffect(() => {
    api<{ shells: ShellInfo[] }>("/api/term/shells")
      .then((s) => setShells(s.shells))
      .catch(() => {});
    if (!entry)
      api<{ recent: string[] }>("/api/code")
        .then((c) => setRecent(c.recent || []))
        .catch(() => {});
  }, [entry]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const body = {
      name,
      kind,
      ...(kind === "local"
        ? { shell, folder }
        : { host, user, port: Number(port) || 22, ...(password ? { password } : {}) }),
    };
    try {
      const r = entry
        ? await api<{ saved: SavedTerm[]; ids?: string[] }>(`/api/term/saved/${entry.id}`, {
            method: "PATCH",
            body: JSON.stringify(body),
          })
        : await post<{ saved: SavedTerm[]; ids?: string[] }>("/api/term/saved", body);
      onSaved(r.saved);
      if (r.ids) onSecrets?.(r.ids);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  /** Forgets the kept password (the terminal itself stays). */
  const forget = async () => {
    if (!entry) return;
    const r = await api<{ ok: boolean; ids: string[] }>(`/api/term/secrets/${entry.id}`, { method: "DELETE" }).catch(
      () => null,
    );
    if (r) {
      setPassword("");
      onSecrets?.(r.ids);
    }
  };

  return createPortal(
    <dialog
      ref={dialog}
      className="dialog term-dlg"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="dialog-in" onSubmit={save}>
        <div className="dialog-head">
          <h3>
            {entry ? t("projects:savedDialog.editTitle", { name: entry.name }) : t("projects:savedDialog.newTitle")}
          </h3>
          <button type="button" className="icon-btn" title={t("common:actions.close")} onClick={onClose}>
            <X />
          </button>
        </div>
        <p className="muted term-dlg-say">{t("projects:savedDialog.lead")}</p>
        <label className="field">
          <span>{t("projects:savedDialog.name")}</span>
          <input
            value={name}
            maxLength={60}
            placeholder={kind === "ssh" ? "user@host" : "PowerShell"}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
        </label>
        <div className="field term-dlg-kind">
          <span>{t("projects:savedDialog.type")}</span>
          <div className="seg">
            <button type="button" className={kind === "local" ? "on" : ""} onClick={() => setKind("local")}>
              <TerminalIcon /> {t("projects:savedDialog.local")}
            </button>
            <button type="button" className={kind === "ssh" ? "on" : ""} onClick={() => setKind("ssh")}>
              <Server /> {t("projects:savedDialog.ssh")}
            </button>
          </div>
        </div>
        {kind === "local" ? (
          <LocalFields {...{ shells, shell, setShell, folder, setFolder }} onBrowse={() => setPicking(true)} />
        ) : (
          <SshFields {...{ host, setHost, user, setUser, port, setPort, password, setPassword, hasSecret, forget }} />
        )}
        {error && (
          <div className="msg-error">
            <TriangleAlert /> <span>{error}</span>
          </div>
        )}
        <div className="dialog-foot">
          <span className="fill" />
          <button type="button" className="btn" onClick={onClose}>
            {t("common:actions.cancel")}
          </button>
          <button type="submit" className="btn primary">
            {t("common:actions.save")}
          </button>
        </div>
      </form>
      {picking && (
        <FolderPicker
          start={folder || null}
          recent={recent}
          onPick={(f) => {
            setFolder(f);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </dialog>,
    document.body,
  );
}
