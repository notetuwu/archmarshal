// The terminals saved to the sidebar: opened with a click from anywhere, an SSH session with one click (its password
// asked for in the terminal itself). Made and changed in a dialog of their own; the list is the sidebar's.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { FolderOpen, Pencil, Server, Terminal as TerminalIcon, Trash2, TriangleAlert, X } from "lucide-react";
import type { SavedTerm, ShellInfo } from "../../shared/term";
import { api, post } from "../api";
import { FolderPicker } from "../code/FolderPicker";
import type { Tab } from "./Term";

/** The sidebar's list: one line each — its icon (an SSH one wears a server), its name, and whether a session of it
 *  is running; its actions under the pointer. */
export function SavedList({
  saved,
  live,
  onOpen,
  onEdit,
  onDelete,
}: {
  saved: SavedTerm[];
  /** Which saved terminals have a session running (by their id). */ live: Record<string, boolean>;
  onOpen: (t: SavedTerm) => void;
  onEdit: (t: SavedTerm) => void;
  onDelete: (t: SavedTerm) => void;
}) {
  const { t } = useTranslation("common");
  return (
    <div className="side-list terms">
      {!saved.length && (
        <span className="nav row quiet">
          <span className="grow">{t("savedTerms.none")}</span>
        </span>
      )}
      {saved.map((e) => (
        <div
          key={e.id}
          role="button"
          tabIndex={0}
          className="nav row"
          title={[
            e.kind === "ssh"
              ? t(e.port && e.port !== 22 ? "savedTerms.sshPort" : "savedTerms.ssh", {
                  user: e.user,
                  host: e.host,
                  port: e.port,
                })
              : t("savedTerms.shell"),
            e.folder,
            live[e.id] && t("savedTerms.running"),
          ]
            .filter(Boolean)
            .join("\n")}
          onClick={() => onOpen(e)}
          onKeyDown={(k) => {
            if (k.target === k.currentTarget && k.key === "Enter") onOpen(e);
          }}
        >
          {e.kind === "ssh" ? <Server /> : <TerminalIcon />}
          <span className="grow">{e.name}</span>
          <span className={`dot${live[e.id] ? " up" : ""}`} />
          <span className="row-acts">
            <button
              className="icon-btn"
              title={t("savedTerms.changeTip")}
              onClick={(k) => {
                k.stopPropagation();
                onEdit(e);
              }}
            >
              <Pencil />
            </button>
            <button
              className="icon-btn"
              title={t("savedTerms.removeTip")}
              onClick={(k) => {
                k.stopPropagation();
                onDelete(e);
              }}
            >
              <Trash2 />
            </button>
          </span>
        </div>
      ))}
    </div>
  );
}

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
          <>
            <label className="field">
              <span>{t("projects:savedDialog.shell")}</span>
              <select value={shell} onChange={(e) => setShell(e.target.value)}>
                <option value="">
                  {shells.length
                    ? t("projects:savedDialog.defaultShellNamed", { shell: shells[0].label })
                    : t("projects:savedDialog.defaultShell")}
                </option>
                {shells.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="field term-dlg-folder">
              <span>{t("projects:savedDialog.folder")}</span>
              <div className="term-dlg-row">
                <input
                  value={folder}
                  spellCheck={false}
                  placeholder={t("projects:savedDialog.folderPlaceholder")}
                  onChange={(e) => setFolder(e.target.value)}
                />
                <button type="button" className="btn" onClick={() => setPicking(true)}>
                  <FolderOpen /> {t("projects:savedDialog.browse")}
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="term-dlg-ssh">
              <label className="field">
                <span>{t("projects:savedDialog.host")}</span>
                <input
                  value={host}
                  spellCheck={false}
                  placeholder="grace.example.com"
                  onChange={(e) => setHost(e.target.value)}
                />
              </label>
              <label className="field">
                <span>{t("projects:savedDialog.user")}</span>
                <input value={user} spellCheck={false} placeholder="root" onChange={(e) => setUser(e.target.value)} />
              </label>
              <label className="field term-dlg-port">
                <span>{t("projects:savedDialog.port")}</span>
                <input
                  value={port}
                  inputMode="numeric"
                  onChange={(e) => setPort(e.target.value.replace(/[^\d]/g, ""))}
                />
              </label>
            </div>
            <label className="field">
              <span>{hasSecret ? t("projects:savedDialog.passwordSaved") : t("projects:savedDialog.password")}</span>
              <div className="term-dlg-row">
                <input
                  type="password"
                  value={password}
                  autoComplete="new-password"
                  placeholder={hasSecret ? "••••••••" : t("projects:savedDialog.passwordPlaceholder")}
                  onChange={(e) => setPassword(e.target.value)}
                />
                {hasSecret && (
                  <button
                    type="button"
                    className="btn"
                    title={t("projects:savedDialog.deletePasswordTip")}
                    onClick={forget}
                  >
                    <Trash2 /> {t("common:actions.delete")}
                  </button>
                )}
              </div>
            </label>
          </>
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
