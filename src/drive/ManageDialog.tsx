// "Share '<name>'" — the one dialog for who has access to a folder or file (server/share/api.ts), opened by the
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
import { Check, Copy, TriangleAlert, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { GUEST_POWERS, type GuestPower, type ShareRole } from "../../shared/drive-share";
import { Avatar } from "../Avatar";
import { shareCreate, shareList } from "./api";
import { useDrive } from "./DriveView";
import { RoleMenu, type RoleChoice } from "./RoleMenu";
import { SharingTab } from "./SharingTab";

/** An address as shares and invites keep it: trimmed and lower-cased (the same rule as the server's, store.ts). */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clean = (s: string) => s.trim().toLowerCase();

/** The field of addresses: chips inside it, and the suggestions under it (a popover, so the dialog never cuts it off). */
function EmailChips({
  to,
  setTo,
  known,
  onBad,
  onSubmit,
  autoFocus,
}: {
  to: string[];
  setTo: (v: string[]) => void;
  known: string[];
  onBad: (email: string) => void;
  onSubmit: () => void;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation("share");
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null),
    field = useRef<HTMLInputElement>(null),
    pop = useRef<HTMLDivElement>(null);
  const hits = useMemo(() => {
    const s = clean(typed);
    return known.filter((k) => !to.includes(k) && (!s || k.includes(s))).slice(0, 6);
  }, [known, to, typed]);
  const shown = open && hits.length > 0;
  useEffect(() => {
    setAt(0);
  }, [typed]);
  useEffect(() => {
    if (autoFocus) field.current?.focus();
  }, [autoFocus]);
  // (Under the field, as wide as it; above it when there's no room below.)
  useLayoutEffect(() => {
    const m = pop.current,
      b = box.current;
    if (!shown || !m || !b) return;
    try {
      m.showPopover();
    } catch {
      /* shown already */
    }
    const r = b.getBoundingClientRect(),
      h = m.offsetHeight;
    m.style.width = `${r.width}px`;
    m.style.left = `${r.left}px`;
    m.style.top = `${window.innerHeight - r.bottom - 8 >= h ? r.bottom + 4 : r.top - h - 4}px`;
    return () => {
      try {
        m.hidePopover();
      } catch {
        /* gone */
      }
    };
  }, [shown, hits.length, to.length]);

  /** Adds what's typed (one address or several, by comma, semicolon or space); false when one isn't an address. */
  const add = (text = typed) => {
    const parts = text
      .split(/[,;\s]+/)
      .map(clean)
      .filter(Boolean);
    const bad = parts.find((p) => !EMAIL_RE.test(p));
    if (bad) {
      onBad(bad);
      return false;
    }
    const left = parts.filter((p, i) => !to.includes(p) && parts.indexOf(p) === i);
    if (left.length) setTo([...to, ...left]);
    setTyped("");
    return true;
  };
  const pick = (email: string) => {
    if (!to.includes(email)) setTo([...to, email]);
    setTyped("");
    field.current?.focus();
  };

  return (
    <div ref={box} className="dv-chips-field" onClick={() => field.current?.focus()}>
      {to.map((email) => (
        <span className="dv-chip" key={email} title={email}>
          <Avatar name={email} />
          <span>{email}</span>
          <button
            type="button"
            title={t("common:actions.remove")}
            onClick={(e) => {
              e.stopPropagation();
              setTo(to.filter((x) => x !== email));
              field.current?.focus();
            }}
          >
            <X />
          </button>
        </span>
      ))}
      <input
        ref={field}
        type="text"
        inputMode="email"
        value={typed}
        spellCheck={false}
        autoComplete="off"
        placeholder={to.length ? "" : t("manage.addPlaceholder")}
        aria-label={t("manage.addPlaceholder")}
        role="combobox"
        aria-expanded={shown}
        aria-autocomplete="list"
        onChange={(e) => {
          const v = e.target.value;
          if (/[,;\s]$/.test(v) && v.trim()) add(v);
          else {
            setTyped(v);
            setOpen(true);
          }
        }}
        onFocus={() => setOpen(true)}
        // (Leaving the field adds what's typed only when it's whole addresses: half of one stays, without a complaint.)
        onBlur={() => {
          setOpen(false);
          const parts = typed
            .split(/[,;\s]+/)
            .map(clean)
            .filter(Boolean);
          if (parts.length && parts.every((p) => EMAIL_RE.test(p))) add();
        }}
        onPaste={(e) => {
          const v = e.clipboardData.getData("text");
          if (/[,;\s]/.test(v.trim())) {
            e.preventDefault();
            add(typed + v);
          }
        }}
        onKeyDown={(e) => {
          if (shown && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setAt((a) => (a + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length);
            return;
          }
          if (e.key === "Escape" && shown) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
            return;
          }
          if (e.key === "Enter") {
            e.preventDefault();
            if (shown && typed) {
              pick(hits[at]);
              return;
            }
            if (typed.trim()) {
              add();
              return;
            }
            if (to.length) onSubmit();
            return;
          }
          if (e.key === "Tab" && shown && typed) {
            e.preventDefault();
            pick(hits[at]);
            return;
          }
          if (e.key === "Backspace" && !typed && to.length) setTo(to.slice(0, -1));
        }}
      />
      {shown && (
        <div
          ref={pop}
          popover="manual"
          className="menu dv-suggest"
          role="listbox"
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="menu-head">
            <span>{t("manage.suggested")}</span>
          </div>
          {hits.map((k, i) => (
            <button
              type="button"
              key={k}
              role="option"
              aria-selected={i === at}
              className={`menu-item${i === at ? " on" : ""}`}
              onMouseEnter={() => setAt(i)}
              onClick={() => pick(k)}
            >
              <Avatar name={k} />
              <span className="grow">{k}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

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
  const [copied, setCopied] = useState("");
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
  const copy = (link: string) => {
    void navigator.clipboard?.writeText(link).then(
      () => {
        setCopied(link);
        setTimeout(() => setCopied(""), 1500);
      },
      () => {
        /* not allowed */
      },
    );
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
          {to.length > 0 && dir && (
            <RoleMenu<ShareRole, GuestPower>
              value={role}
              title={t("dialog.role")}
              choices={roles}
              onPick={setRole}
              shown={
                may.length
                  ? t("people.withMore", {
                      role: role === "upload" ? t("people.upload") : t("people.view"),
                      count: may.length,
                    })
                  : role === "upload"
                    ? t("people.upload")
                    : t("people.view")
              }
              extras={{
                head: t("people.mayHead"),
                on: may,
                onToggle: (p) => setMay((m) => GUEST_POWERS.filter((x) => (x === p ? !m.includes(p) : m.includes(x)))),
                items: [
                  { id: "delete", label: t("people.mayDelete"), tip: t("people.mayDeleteTip") },
                  { id: "rename", label: t("people.mayRename"), tip: t("people.mayRenameTip") },
                  { id: "move", label: t("people.mayMove"), tip: t("people.mayMoveTip") },
                  { id: "mkdir", label: t("people.mayMkdir"), tip: t("people.mayMkdirTip") },
                ],
              }}
            />
          )}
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

        {links.length > 0 && (
          <div className="dv-links">
            <p className="small">{t("dialog.link")}</p>
            {links.map((l) => (
              <div className="dv-link" key={l.link}>
                <Avatar name={l.email} />
                <span className="dv-link-text">
                  <b>{l.email}</b>
                  <code>{l.link}</code>
                </span>
                <button type="button" className="btn small" onClick={() => copy(l.link)}>
                  {copied === l.link ? <Check /> : <Copy />}
                  {copied === l.link ? t("manage.copied") : t("common:actions.copy")}
                </button>
              </div>
            ))}
          </div>
        )}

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
