// What the people being invited may do, beside the share dialog's field (a RoleMenu): view or upload, and the
// extras ticked under it (delete, rename, move, make folders).
import { useTranslation } from "react-i18next";
import { GUEST_POWERS, type GuestPower, type ShareRole } from "../../../shared/drive-share";
import { RoleMenu, type RoleChoice } from "../RoleMenu";

export function InviteRole({
  role,
  setRole,
  may,
  setMay,
  roles,
}: {
  role: ShareRole;
  setRole: (r: ShareRole) => void;
  may: GuestPower[];
  setMay: (f: (m: GuestPower[]) => GuestPower[]) => void;
  roles: RoleChoice<ShareRole>[];
}) {
  const { t } = useTranslation("share");
  return (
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
  );
}
