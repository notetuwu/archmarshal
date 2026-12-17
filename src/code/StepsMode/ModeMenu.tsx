// The mode button (icon and name) with its menu: how much code mode, or a plain chat, may do without asking.
import { useTranslation } from "react-i18next";
import type { CodeAllow } from "../../../shared/code";
import { PickMenu } from "../../PickMenu";
import { MODES } from "./mode-shared";

/** The mode button (icon and name) with its menu (PickMenu.tsx): each mode with its icon, name and what it does. */
export function ModeMenu({
  allow,
  onAllow,
  order,
  fixed,
  small,
}: {
  allow: CodeAllow;
  onAllow: (a: CodeAllow) => void;
  order: CodeAllow[];
  /** A plain chat's (ChatMode): the icon alone, and what the modes mean for its terminals. */ small?: boolean;
  /** The mode can't be changed (a chat that keeps going). */ fixed?: boolean;
}) {
  const { t } = useTranslation("code");
  const m = MODES[allow],
    Icon = m.icon;
  const words = (k: CodeAllow, what: "label" | "tip") =>
    t(small ? `stepsMode.chatModes.${k as "ask" | "edits" | "all"}.${what}` : MODES[k][what]);
  if (fixed)
    return (
      <span className="cp-tool cp-mode steps-mode fixed" data-mode={allow} title={t("stepsMode.fixedTip")}>
        <Icon />
        <span className="cp-label">{t(m.label)}</span>
      </span>
    );
  return (
    <PickMenu
      className="steps-mode"
      small={small}
      value={allow}
      onPick={onAllow}
      head={t(small ? "stepsMode.chatModes.head" : "stepsMode.modeHead")}
      headMore={small ? undefined : t("stepsMode.modeHeadKey")}
      title={small ? `${words(allow, "label")}: ${words(allow, "tip")}` : t("stepsMode.modeTip")}
      choices={order.map((k) => ({ id: k, icon: MODES[k].icon, label: words(k, "label"), tip: words(k, "tip") }))}
    />
  );
}
