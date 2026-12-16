// The rows of who a folder or a file is shared with (server/share/api.ts). In the share dialog (ManageDialog.tsx),
// "People with access" as Google Drive lists them: the owner first ("You"), then each person with a round avatar,
// the address, and at the right what they may do, a RoleMenu that also takes the access away. Two groups:
// **Direct**: the shares of this item itself — a role picked is saved at once, "Remove access" asks first.
// **Through inheritance**: the shares of the folders above that reach into it, with the folder's name — changed or
// removed here only over an override (server/share/store.ts): a role makes an override with it, "Remove access
// here" a "none" override, and "Back to inheritance" takes the override away. A folder closed to someone closes
// everything in it: further down the row only says so, and which folder to open again. A file has View alone (a file share is
// never uploaded into).
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { OverrideRole, ShareRole } from "../../shared/drive-share";
import { Avatar } from "../Avatar";
import { UserRound } from "lucide-react";
import { formatDate } from "../i18n/format";
import { shareCovering, shareDel, shareOverride, shareOverrideDel, sharePatch, type ShareView } from "./api";
import { useDrive } from "./DriveView";
import { RoleMenu, type RoleChoice } from "./RoleMenu";

/** The shares covering one folder or file. `version`, when it changes, is a cue to read again (the Manage dialog bumps
 *  it after a share went through). `onChange`, when given, is called after a role change, a removal or an override
 *  went through (the page that opened it can read again). */
export function SharingTab({ drive, rel, version = 0, onChange, dir = true, owner = "" }: { drive: string; rel: string; version?: number; onChange?: () => void; dir?: boolean; owner?: string }) {
  const { t } = useTranslation("share");
  const { toast } = useDrive();
  const [shares, setShares] = useState<ShareView[] | null>(null);
  const load = useCallback(() => {
    shareCovering(drive, rel).then((r) => setShares(r.shares), (e) => { setShares([]); toast((e as Error).message, true); });
  }, [drive, rel, toast]);
  useEffect(() => { load(); }, [load, version]);
  const direct = (shares || []).filter((s) => !s.inherited);
  const inherited = (shares || []).filter((s) => s.inherited);
  const setRole = (s: ShareView, role: ShareRole) => {
    if (s.role === role) return;
    sharePatch(s.id, role).then((r) => { setShares((list) => (list || []).map((x) => (x.id === s.id ? r.share : x))); onChange?.(); },
      (e) => toast(t("props.roleFailed", { error: (e as Error).message }), true));
  };
  const remove = (s: ShareView) => {

    shareDel(s.id).then(() => { setShares((list) => (list || []).filter((x) => x.id !== s.id)); toast(t("props.removed", { email: s.email })); onChange?.(); },
      (e) => toast((e as Error).message, true));
  };
  // An override over one inherited share: "change here only" (a role), "remove here" ("none"), and back to the
  // shares alone (the override taken away).
  const setOverride = (s: ShareView, role: OverrideRole) => {
    if (s.effective === role) return; // (what they already have here)
    shareOverride({ drive, rel, email: s.email, role }).then(() => { load(); onChange?.(); },
      (e) => toast(t("props.overrideFailed", { error: (e as Error).message }), true));
  };
  const backToShares = (s: ShareView) => {
    shareOverrideDel(drive, rel, s.email).then(() => { load(); onChange?.(); },
      (e) => toast(t("props.overrideFailed", { error: (e as Error).message }), true));
  };
  // What a role is called on a row's button, and the choices of its menu. A file is looked at, never uploaded into
  // (the server keeps a file's share at "view"), so a file's menu has View and the removal alone.
  const roleName = (r: OverrideRole | undefined) => (r === "none" ? t("manage.noAccess") : r === "upload" && dir ? t("people.upload") : t("people.view"));
  const roles: RoleChoice<ShareRole>[] = [
    { id: "view", label: t("people.view"), tip: dir ? t("people.viewTip") : t("people.viewFileTip") },
    ...(dir ? [{ id: "upload" as const, label: t("people.upload"), tip: t("people.uploadTip") }] : []),
  ];
  const from = (s: ShareView) => s.ancestor || s.name;
  return (
    <div className="dv-people">
      <h4 className="dv-people-title">{t("people.title")}</h4>
      <div className="dv-person">
        <span className="avatar dv-me"><UserRound /></span>
        <span className="dv-person-name"><b>{t("people.you")}</b>{owner && <small>{owner}</small>}</span>
        <span className="dv-person-role">{t("people.owner")}</span>
      </div>
      {shares === null && <p className="dv-people-quiet">{t("drive:loading")}</p>}
      {shares !== null && !shares.length && <p className="dv-people-quiet">{dir ? t("people.noneFolder") : t("people.noneFile")}</p>}
      {shares !== null && shares.length > 0 && <>
        {direct.length > 0 && <h5 className="dv-people-h">{t("props.direct")}</h5>}
        {direct.map((s) => (
          <div className="dv-person" key={s.id}>
            <Avatar name={s.email} />
            <span className="dv-person-name"><b title={s.email}>{s.email}</b><small>{s.closedBy ? t("people.closedBy", { folder: s.closedBy }) : t("props.since", { date: formatDate(s.created, { dateStyle: "medium" }) })}</small></span>
            <RoleMenu<ShareRole | "remove"> value={s.role} shown={roleName(s.role)} title={t("people.roleTip", { email: s.email })}
              choices={[...roles, { id: "remove", label: t("people.remove"), sep: true }]}
              onPick={(id) => (id === "remove" ? remove(s) : setRole(s, id))} />
          </div>
        ))}
        {inherited.length > 0 && <h5 className="dv-people-h">{t("props.inherited")}</h5>}
        {inherited.map((s) => (
          <div className={`dv-person${s.effective === "none" ? " off" : ""}`} key={s.id}>
            <Avatar name={s.email} />
            <span className="dv-person-name"><b title={s.email}>{s.email}</b>
              <small>{s.closedBy ? t("people.closedBy", { folder: s.closedBy }) : s.overridden ? (s.effective === "none" ? t("people.removedHere", { ancestor: from(s) }) : t("people.changedHere", { ancestor: from(s) })) : t("people.from", { ancestor: from(s) })}</small>
            </span>
            <RoleMenu<OverrideRole | "back"> value={s.effective || s.role} shown={roleName(s.effective)} disabled={!!s.closedBy} title={s.closedBy ? t("people.closedByTip", { folder: s.closedBy }) : t("people.roleHereTip", { email: s.email })}
              choices={[...roles, { id: "none", label: t("people.removeHere"), tip: t("people.removeHereTip", { ancestor: from(s) }), sep: true },
                ...(s.overridden ? [{ id: "back" as const, label: t("people.back"), tip: t("people.backTip", { ancestor: from(s) }) }] : [])]}
              onPick={(id) => (id === "back" ? backToShares(s) : setOverride(s, id))} />
          </div>
        ))}
      </>}
    </div>
  );
}
