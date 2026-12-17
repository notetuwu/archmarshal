// "Share '<name>'" — the one dialog for who has access to a folder or file (server/share/api/), opened by the
// right-click's "Give access to…" and the sidebar's "Manage access", as Google Drive's share dialog:
//   · "Add people by email": one field holding the addresses picked as chips (Enter, comma, space or a paste of
//     several adds them; Backspace in the empty field takes the last back), with its own list of suggestions under
//     it — the addresses invites have gone to before, filtered as one types, picked with the arrows and Enter or a
//     click. Once someone is in it, what they may do (a RoleMenu) sits beside it, and Share under it, with a line
//     saying how they'll get in (an email, or a link to send them).
//   · A warning, once someone is in it, not to share private folders.
//   · A one-line notice when sharing isn't set up yet (Settings → Sharing): the links work only on this computer.
//   · The invite links that weren't mailed, each to copy.
//   · "People with access" (SharingTab): you, then the people it's shared with directly and through folders above.
// The kit's dialog, as NameDialog.
import { TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { GuestPower, ShareRole } from "../../../shared/drive-share";
import { shareCreate, shareList } from "../api";
import { useDrive } from "../context";
import type { RoleChoice } from "../RoleMenu";
import { SharingTab } from "../SharingTab";
import { EmailChips } from "./EmailChips";
import { InviteLinks } from "./InviteLinks";
import { InviteRole } from "./InviteRole";

export function ManageDialog({
  drive,
  rel,
  name,
  dir = true,
  onClose,
  onChange,
}: {
  drive: string;
  rel: string;
  name: string;
  dir?: boolean;
  onClose: () => void;
  onChange?: () => void;
}) {
  const { t } = useTranslation("share");
  const { toast } = useDrive();
  const [to, setTo] = useState<string[]>([]);
  const [role, setRole] = useState<ShareRole>("view");
  const [may, setMay] = useState<GuestPower[]>([]); // what else they may do: nothing unless ticked
  const [known, setKnown] = useState<string[]>([]);
  const [ready, setReady] = useState<{ public: boolean; mail: boolean; paused: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [links, setLinks] = useState<{ email: string; link: string }[]>([]);
  const [ver, setVer] = useState(0); // bumped after a share went through: the people below are read again
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    box.current?.showModal();
  }, []);
  // (The addresses to suggest, and whether links reach other people and go out by mail.)
  useEffect(() => {
    shareList().then(
      (r) => {
        setKnown((r.known || []).map((k) => k.email));
        setReady({ public: !!r.funnel?.address, mail: !!r.mail?.connected, paused: !!r.funnel?.paused });
      },
      () => {
        /* no list */
      },
    );
  }, []);

  const roles: RoleChoice<ShareRole>[] = [
    { id: "view", label: t("people.view"), tip: dir ? t("people.viewTip") : t("people.viewFileTip") },
    ...(dir ? [{ id: "upload" as const, label: t("people.upload"), tip: t("people.uploadTip") }] : []),
  ];
  const go = () => {
    if (!to.length || busy || ready?.paused) return;
    setBusy(true);
    shareCreate({ drive, rel, emails: to, role: dir ? role : "view", may: dir ? may : [] })
      .then(
        (r) => {
          const mailed = r.invites.filter((i) => i?.sent).length;
          const copy = r.invites.flatMap((i, n) =>
            i?.link && !i.sent ? [{ email: r.shares[n]?.email || "", link: i.link }] : [],
          );
          setLinks(copy);
          if (mailed)
            toast(
              mailed === 1
                ? t("dialog.invited", { email: r.shares.find((_, n) => r.invites[n]?.sent)?.email })
                : t("dialog.invitedMany", { count: mailed }),
            );
          if (!mailed && !copy.length) toast(t("dialog.linkMissing"), true);
          setTo([]);
          setVer((v) => v + 1);
          onChange?.();
        },
        (e) => toast(t("dialog.failed", { error: (e as Error).message }), true),
      )
      .finally(() => setBusy(false));
  };

  return (
    <dialog
      ref={box}
      tabIndex={-1}
      className="dialog dv-share"
      onCancel={onClose}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog-in">
        <div className="dialog-head">
          <h3 title={name}>{t("manage.title", { name })}</h3>
          <button
            type="button"
            className="icon-btn"
            tabIndex={-1}
            title={t("common:actions.cancelEscTip")}
            onClick={onClose}
          >
            <X />
          </button>
        </div>

        <div className="dv-invite">
          <EmailChips
            to={to}
            setTo={setTo}
            known={known}
            autoFocus
            onSubmit={go}
            onBad={(email) => toast(t("dialog.invalid", { email }), true)}
          />
          {to.length > 0 && dir && <InviteRole role={role} setRole={setRole} may={may} setMay={setMay} roles={roles} />}
        </div>
        {to.length > 0 && (
          <div className="dv-invite-go">
            <span className="muted small">{ready?.mail && ready.public ? t("manage.byMail") : t("manage.byLink")}</span>
            <button type="button" className="btn primary" disabled={busy || ready?.paused} onClick={go}>
              {t("dialog.share")}
            </button>
          </div>
        )}

        {to.length > 0 && dir && (
          <p className="dv-share-note">
            <TriangleAlert />
            {role === "upload" ? t("manage.privateUpload") : t("manage.private")}
          </p>
        )}
        {ready && !ready.public && (
          <p className="dv-share-note">
            <TriangleAlert />
            {ready.paused ? t("manage.paused") : t("manage.notSetUp")}
          </p>
        )}

        {links.length > 0 && <InviteLinks links={links} />}

        <SharingTab drive={drive} rel={rel} version={ver} dir={dir} onChange={onChange} />

        <div className="dialog-foot">
          <span className="fill" />
          <button type="button" className="btn primary" onClick={onClose}>
            {t("manage.done")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
