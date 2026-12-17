// "Link for apps: '<name>'" — a link a program such as the trip planner reads one folder with (server/share/applinks.ts),
// opened by the right-click's "Copy link for apps…" on a folder, the owner's and a guest's. The owner picks what the
// program may do (view, or upload too); a guest's acts as them, or only looks. Made, it's copied at once and shown with Copy; under it
// the links there are (the owner's to this folder; a guest's, all of theirs), each with Revoke. Settings → Sharing
// lists every one as well. The kit's dialog, as ManageDialog.
import { Check, Copy, TriangleAlert, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ShareRole } from "../../shared/drive-share";
import {
  appLinkMake,
  appLinkRevoke,
  fmtWhen,
  guestAppLinkMake,
  guestAppLinkRevoke,
  guestAppLinks,
  shareList,
  type AppLinkView,
} from "./api";
import { useDrive } from "./DriveView";
import { GUEST } from "./guest";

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
  const [links, setLinks] = useState<AppLinkView[]>([]);
  const [ready, setReady] = useState<{ public: boolean; paused: boolean } | null>(
    GUEST ? { public: true, paused: false } : null,
  );
  const box = useRef<HTMLDialogElement>(null),
    field = useRef<HTMLInputElement>(null);
  // (The label field first: showModal itself would put the keyboard on the first button.)
  useEffect(() => {
    box.current?.showModal();
    field.current?.focus();
  }, []);
  const refresh = useCallback(() => {
    if (GUEST) {
      guestAppLinks().then(
        (r) => setLinks(r.links),
        () => {
          /* none */
        },
      );
      return;
    }
    shareList().then(
      (r) => {
        setReady({ public: !!r.funnel?.address, paused: !!r.funnel?.paused });
        setLinks((r.applinks || []).filter((l) => l.driveId === drive && (l.drivePath || "") === rel));
      },
      () => {
        /* none */
      },
    );
  }, [drive, rel]);
  useEffect(() => {
    refresh();
  }, [refresh]);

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
        {GUEST ? (
          <div className="seg" role="group" aria-label={t("applink.role")}>
            <button
              type="button"
              className={look ? "" : "on"}
              title={t("applink.asMeTip")}
              onClick={() => setLook(false)}
            >
              {t("applink.asMe")}
            </button>
            <button
              type="button"
              className={look ? "on" : ""}
              title={t("applink.onlyViewTip")}
              onClick={() => setLook(true)}
            >
              {t("applink.onlyView")}
            </button>
          </div>
        ) : (
          <div className="seg" role="group" aria-label={t("applink.role")}>
            <button
              type="button"
              className={role === "view" ? "on" : ""}
              title={t("applink.viewTip")}
              onClick={() => setRole("view")}
            >
              {t("applink.view")}
            </button>
            <button
              type="button"
              className={role === "upload" ? "on" : ""}
              title={t("applink.uploadTip")}
              onClick={() => setRole("upload")}
            >
              {t("applink.upload")}
            </button>
            <button
              type="button"
              className={role === "edit" ? "on" : ""}
              title={t("applink.editTip")}
              onClick={() => setRole("edit")}
            >
              {t("applink.edit")}
            </button>
          </div>
        )}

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

        {links.length > 0 && (
          <div className="dv-links">
            <p className="small">{GUEST ? t("applink.yours") : t("applink.here")}</p>
            {links.map((l) => (
              <div className="dv-link" key={l.id}>
                <span className="dv-link-text">
                  <b>
                    {l.label || t("applink.unnamed")}
                    {GUEST && l.name ? ` · ${l.name}` : ""}
                    {GUEST && l.role === "view" ? ` · ${t("applink.onlyView")}` : ""}
                    {!GUEST
                      ? ` · ${l.role === "edit" ? t("applink.edit") : l.role === "upload" ? t("applink.upload") : t("applink.view")}`
                      : ""}
                  </b>
                  <code>
                    {t("applink.madeOn", { when: fmtWhen(l.created) })} ·{" "}
                    {l.lastUsed ? t("applink.usedOn", { when: fmtWhen(l.lastUsed) }) : t("applink.neverUsed")}
                  </code>
                </span>
                <button type="button" className="btn small" title={t("applink.revokeTip")} onClick={() => revoke(l.id)}>
                  {t("applink.revoke")}
                </button>
              </div>
            ))}
          </div>
        )}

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
