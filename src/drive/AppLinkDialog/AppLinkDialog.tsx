// "Link for apps: '<name>'" — a link a program such as the trip planner reads one folder with (server/share/applinks.ts),
// opened by the right-click's "Copy link for apps…" on a folder, the owner's and a guest's. The owner picks what the
// program may do (view, or upload too); a guest's acts as them, or only looks. Made, it's copied at once and shown with Copy; under it
// the links there are (the owner's to this folder; a guest's, all of theirs), each with Revoke. Settings → Sharing
// lists every one as well. The kit's dialog, as ManageDialog.
import { Check, Copy, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ShareRole } from "../../../shared/drive-share";
import { appLinkMake, appLinkRevoke, guestAppLinkMake, guestAppLinkRevoke } from "../api";
import { useDrive } from "../context";
import { GUEST } from "../guest";
import { AppLinkList } from "./AppLinkList";
import { AppLinkRole } from "./AppLinkRole";
import { useAppLinks } from "./useAppLinks";

export function AppLinkDialog({
  drive,
  rel,
  name,
  onClose,
}: {
  drive: string;
  rel: string;
  name: string;
  onClose: () => void;
}) {
  const { t } = useTranslation("share");
  const { toast } = useDrive();
  const [label, setLabel] = useState("");
  const [role, setRole] = useState<ShareRole | "edit">("view");
  const [look, setLook] = useState(false); // (A guest's: to look only, whatever they may do.)
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ link: string; id: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDialogElement>(null),
    field = useRef<HTMLInputElement>(null);
  // (The label field first: showModal itself would put the keyboard on the first button.)
  useEffect(() => {
    box.current?.showModal();
    field.current?.focus();
  }, []);
  const { links, ready, refresh } = useAppLinks(drive, rel);

  const copy = (link: string, said = false) =>
    navigator.clipboard
      ?.writeText(link)
      .then(
        () => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
          return true;
        },
        () => false,
      )
      .then((ok) => {
        if (said) toast(ok ? t("applink.made") : t("applink.madeNoCopy"));
      });
  const make = () => {
    if (busy) return;
    setBusy(true);
    (GUEST
      ? guestAppLinkMake({ drive, dir: rel, label: label.trim(), ...(look ? { role: "view" as const } : {}) })
      : appLinkMake({ drive, rel, role, label: label.trim() })
    )
      .then(
        (r) => {
          setMade({ link: r.link, id: r.applink.id });
          setLabel("");
          void copy(r.link, true);
          refresh();
        },
        (e) => toast((e as Error).message, true),
      )
      .finally(() => setBusy(false));
  };
  const revoke = (id: string) => {
    (GUEST ? guestAppLinkRevoke(id) : appLinkRevoke(id)).then(
      () => {
        toast(t("applink.revoked"));
        if (made?.id === id) setMade(null);
        refresh();
      },
      (e) => toast((e as Error).message, true),
    );
  };
  const cannot = !!ready && (!ready.public || ready.paused);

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
          <h3 title={name}>{t("applink.title", { name })}</h3>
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
        <p className="muted small">{GUEST ? t("applink.guestLead") : t("applink.lead")}</p>
        <p className="dv-share-note">
          <TriangleAlert />
          {t("applink.password")}
        </p>
        {cannot && (
          <p className="dv-share-note">
            <TriangleAlert />
            {ready?.paused ? t("applink.paused") : t("applink.notSetUp")}
          </p>
        )}

        <label className="field">
          {t("applink.label")}
          <input
            ref={field}
            value={label}
            maxLength={80}
            placeholder={t("applink.placeholder")}
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                make();
              }
            }}
          />
        </label>
        <AppLinkRole role={role} setRole={setRole} look={look} setLook={setLook} />

        {made && (
          <div className="dv-links">
            <div className="dv-link">
              <span className="dv-link-text">
                <b>{t("applink.unnamed")}</b>
                <code>{made.link}</code>
              </span>
              <button type="button" className="btn small" onClick={() => void copy(made.link)}>
                {copied ? <Check /> : <Copy />}
                {copied ? t("applink.copied") : t("common:actions.copy")}
              </button>
            </div>
          </div>
        )}

        {links.length > 0 && <AppLinkList links={links} onRevoke={revoke} />}

        <div className="dialog-foot">
          <span className="fill" />
          <button type="button" className="btn" onClick={onClose}>
            {t("manage.done")}
          </button>
          <button type="button" className="btn primary" disabled={busy || cannot} onClick={make}>
            {t("applink.make")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
