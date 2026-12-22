// One entry of a menu: an icon, the words, keys or a note at the right; its tooltip says what it does.
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export function Item({
  icon: Icon,
  label,
  hint,
  title,
  disabled,
  onClick,
}: {
  icon?: LucideIcon;
  label: ReactNode;
  hint?: ReactNode;
  title?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" role="menuitem" className="menu-item" disabled={disabled} title={title} onClick={onClick}>
      {Icon ? <Icon /> : <span className="ctx-noico" />}
      <span className="grow">{label}</span>
      {hint != null && hint !== "" && <span className="cap">{hint}</span>}
    </button>
  );
}
