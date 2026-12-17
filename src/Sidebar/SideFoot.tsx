// The bottom of the left bar: rebuilding the program, the terminal drawer, games, settings and theme.
import { useTranslation } from "react-i18next";
import { Gamepad2, Palette, Settings, Terminal } from "lucide-react";
import { Rebuild } from "../Rebuild";

interface Props {
  termOpen: boolean;
  onTerm: () => void;
  games: boolean;
  onGames: () => void;
  settingsOpen?: string;
  onSettings: (at?: { place: "local" | "theme" }) => void;
}

export function SideFoot({ termOpen, onTerm, games, onGames, settingsOpen, onSettings }: Props) {
  const { t } = useTranslation("common");
  return (
    <>
      <span className="side-fill" />
      <Rebuild />
      <button className={`nav${termOpen ? " on" : ""}`} onClick={onTerm} title={t("sidebar.terminalTip")}>
        <Terminal />
        <span className="grow">{t("sidebar.terminal")}</span>
      </button>
      <button className={`nav${games ? " on" : ""}`} onClick={onGames} title={t("sidebar.games")}>
        <Gamepad2 />
        <span className="grow">{t("sidebar.games")}</span>
      </button>
      <button
        className={`nav${settingsOpen && settingsOpen !== "theme" ? " on" : ""}`}
        onClick={() => onSettings()}
        title={t("sidebar.settings")}
      >
        <Settings />
        <span className="grow">{t("sidebar.settings")}</span>
      </button>
      <button
        className={`nav${settingsOpen === "theme" ? " on" : ""}`}
        onClick={() => onSettings({ place: "theme" })}
        title={t("sidebar.theme")}
      >
        <Palette />
        <span className="grow">{t("sidebar.theme")}</span>
      </button>
    </>
  );
}
