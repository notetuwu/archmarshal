// A tool of the reading view's top bar: an icon button, lit when on.
import type { LucideIcon } from "lucide-react";

export const Tool = ({
  title,
  icon: Icon,
  onUse,
  on,
  disabled,
}: {
  title: string;
  icon: LucideIcon;
  onUse: () => void;
  on?: boolean;
  disabled?: boolean;
}) => (
  <button className={`icon-btn${on ? " on" : ""}`} title={title} aria-label={title} disabled={disabled} onClick={onUse}>
    <Icon />
  </button>
);
