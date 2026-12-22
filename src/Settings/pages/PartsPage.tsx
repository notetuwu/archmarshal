// Settings → Features: whether AI is used at all, and which parts the left bar shows (shared/types SideSettings,
// src/side.ts). The first start asks the same (src/FirstStart.tsx).
import { useTranslation } from "react-i18next";
import type { SettingsView, SidePart, SideSettings } from "../../../shared/types";
import { put } from "../../api";
import { AI_PARTS, SIDE_PARTS } from "../../side";

/** What's saved when AI is switched: without it the terminals go from the left bar too (they can be put back). */
export const withAi = (side: SideSettings, ai: boolean): Partial<SideSettings> => {
  const rest = side.hide.filter((p) => p !== "terminals" && p !== "games");
  return { ai, hide: ai ? rest : [...rest, "terminals", "games"] };
};

export function PartsPage({
  side,
  brand,
  onSaved,
  onNote,
}: {
  side: SideSettings;
  brand: string;
  onSaved: (s: SettingsView) => void;
  onNote: (note: string) => void;
}) {
  const { t } = useTranslation("settings");
  const save = async (patch: Partial<SideSettings>) => {
    onNote(t("head.saving"));
    try {
      onSaved(await put<SettingsView>("/api/settings", { side: patch }));
      onNote(t("common:actions.saved"));
    } catch (e) {
      onNote((e as Error).message);
    }
  };
  const names: Record<SidePart, string> = {
    newChat: t("common:sidebar.newChat"),
    search: t("common:sidebar.search"),
    projects: t("common:sidebar.projects"),
    chats: t("common:sidebar.chats"),
    terminals: t("common:sidebar.terminals"),
    apps: t("common:sidebar.apps"),
    games: t("common:sidebar.games"),
  };
  return (
    <>
      <h2>{t("parts.ai")}</h2>
      <div className="box">
        <label className="check">
          <input type="checkbox" checked={side.ai} onChange={(e) => save(withAi(side, e.target.checked))} />
          <span>{t("parts.useAi")}</span>
        </label>
        <span className="muted small">{t(side.ai ? "parts.aiOnAbout" : "parts.aiOffAbout", { brand })}</span>
      </div>
      <h2>{t("parts.side")}</h2>
      <div className="box">
        {SIDE_PARTS.filter((p) => side.ai || !AI_PARTS.includes(p)).map((p) => (
          <label className="check" key={p}>
            <input
              type="checkbox"
              checked={!side.hide.includes(p)}
              onChange={(e) => save({ hide: e.target.checked ? side.hide.filter((x) => x !== p) : [...side.hide, p] })}
            />
            <span>{names[p]}</span>
          </label>
        ))}
        <span className="muted small">{t("parts.sideAbout")}</span>
      </div>
    </>
  );
}
