// The fields of a saved terminal's dialog (Saved.tsx) for each kind: a shell in a folder on this computer, or SSH to
// another (host, user, port and a kept password).
import { useTranslation } from "react-i18next";
import { FolderOpen, Trash2 } from "lucide-react";
import type { ShellInfo } from "../../shared/term";

/** A shell on this computer: which one, and the folder it starts in. */
export function LocalFields({
  shells,
  shell,
  setShell,
  folder,
  setFolder,
  onBrowse,
}: {
  shells: ShellInfo[];
  shell: string;
  setShell: (s: string) => void;
  folder: string;
  setFolder: (f: string) => void;
  onBrowse: () => void;
}) {
  const { t } = useTranslation("projects");
  return (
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
          <button type="button" className="btn" onClick={onBrowse}>
            <FolderOpen /> {t("projects:savedDialog.browse")}
          </button>
        </div>
      </div>
    </>
  );
}

/** SSH to another computer: its host, the user, the port, and the password (kept, or to forget). */
export function SshFields({
  host,
  setHost,
  user,
  setUser,
  port,
  setPort,
  password,
  setPassword,
  hasSecret,
  forget,
}: {
  host: string;
  setHost: (s: string) => void;
  user: string;
  setUser: (s: string) => void;
  port: string;
  setPort: (s: string) => void;
  password: string;
  setPassword: (s: string) => void;
  /** A password is kept already. */ hasSecret?: boolean;
  /** Forgets the kept password. */ forget: () => void;
}) {
  const { t } = useTranslation("projects");
  return (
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
          <input value={port} inputMode="numeric" onChange={(e) => setPort(e.target.value.replace(/[^\d]/g, ""))} />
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
            <button type="button" className="btn" title={t("projects:savedDialog.deletePasswordTip")} onClick={forget}>
              <Trash2 /> {t("common:actions.delete")}
            </button>
          )}
        </div>
      </label>
    </>
  );
}
