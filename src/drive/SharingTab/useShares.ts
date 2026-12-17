// The shares covering one folder or file, read and changed for the share dialog's people (SharingTab.tsx): a direct
// share's role, extras and removal; an inherited one's override here, and back to inheritance.
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { GUEST_POWERS, type GuestPower, type OverrideRole, type ShareRole } from "../../../shared/drive-share";
import { shareCovering, shareDel, shareOverride, shareOverrideDel, sharePatch, type ShareView } from "../api";
import { useDrive } from "../context";

/** One power ticked or unticked in a list, in GUEST_POWERS' order. */
const toggle = (list: readonly GuestPower[], p: GuestPower) =>
  GUEST_POWERS.filter((x) => (x === p ? !list.includes(p) : list.includes(x)));

/** `version`, when it changes, reads them again; `onChange` is called after a change went through. */
export function useShares(drive: string, rel: string, version: number, onChange?: () => void) {
  const { t } = useTranslation("share");
  const { toast } = useDrive();
  const [shares, setShares] = useState<ShareView[] | null>(null);
  const load = useCallback(() => {
    shareCovering(drive, rel).then(
      (r) => setShares(r.shares),
      (e) => {
        setShares([]);
        toast((e as Error).message, true);
      },
    );
  }, [drive, rel, toast]);
  useEffect(() => {
    load();
  }, [load, version]);
  const setRole = (s: ShareView, role: ShareRole) => {
    if (s.role === role) return;
    sharePatch(s.id, { role }).then(
      (r) => {
        setShares((list) => (list || []).map((x) => (x.id === s.id ? r.share : x)));
        onChange?.();
      },
      (e) => toast(t("props.roleFailed", { error: (e as Error).message }), true),
    );
  };
  const setMay = (s: ShareView, p: GuestPower) => {
    sharePatch(s.id, { may: toggle(s.may || [], p) }).then(
      (r) => {
        setShares((list) => (list || []).map((x) => (x.id === s.id ? { ...x, ...r.share, may: r.share.may } : x)));
        onChange?.();
      },
      (e) => toast(t("props.roleFailed", { error: (e as Error).message }), true),
    );
  };
  const remove = (s: ShareView) => {
    shareDel(s.id).then(
      () => {
        setShares((list) => (list || []).filter((x) => x.id !== s.id));
        toast(t("props.removed", { email: s.email }));
        onChange?.();
      },
      (e) => toast((e as Error).message, true),
    );
  };
  // An override over one inherited share: "change here only" (a role), "remove here" ("none"), and back to the
  // shares alone (the override taken away).
  const setOverride = (s: ShareView, role: OverrideRole) => {
    if (s.effective === role) return; // (what they already have here)
    // (What else they may do here goes along: a role picked here doesn't take that away.)
    shareOverride({ drive, rel, email: s.email, role, ...(role === "none" ? {} : { may: s.effectiveMay || [] }) }).then(
      () => {
        load();
        onChange?.();
      },
      (e) => toast(t("props.overrideFailed", { error: (e as Error).message }), true),
    );
  };
  const setMayHere = (s: ShareView, p: GuestPower) => {
    const role = s.effective && s.effective !== "none" ? s.effective : s.role;
    shareOverride({ drive, rel, email: s.email, role, may: toggle(s.effectiveMay || [], p) }).then(
      () => {
        load();
        onChange?.();
      },
      (e) => toast(t("props.overrideFailed", { error: (e as Error).message }), true),
    );
  };
  const backToShares = (s: ShareView) => {
    shareOverrideDel(drive, rel, s.email).then(
      () => {
        load();
        onChange?.();
      },
      (e) => toast(t("props.overrideFailed", { error: (e as Error).message }), true),
    );
  };
  return { shares, setRole, setMay, remove, setOverride, setMayHere, backToShares };
}
