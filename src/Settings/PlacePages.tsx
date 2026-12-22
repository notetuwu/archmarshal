// Settings' places that are a panel of their own (usage, web search, voice, apps, skills, accounts, the code editor,
// phone, sharing, maps, start page, language, theme, updates): which one shows for the place picked.
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { Theme } from "../../shared/theme";
import type { AppInfo, SettingsView } from "../../shared/types";
import { AccountsTab } from "./pages/AccountsTab";
import { AppsTab } from "./pages/AppsTab";
import { KeysTab } from "./pages/KeysTab";
import { AiSettings } from "../code/settings/AiSettings";
import { GitSettings } from "../code/settings/GitSettings";
import { CodeThemeSettings } from "../code/settings/CodeThemeSettings";
import { SnippetSettings } from "../code/settings/SnippetSettings";
import { SaveSettings } from "../code/settings/SaveSettings";
import { BreadcrumbsSetting } from "../code/Breadcrumbs";
import { LspTab } from "./pages/LspTab";
import { LimitsPanel } from "./pages/LimitsPanel";
import { SearxngPanel } from "./pages/SearxngPanel";
import { SkillsTab } from "./pages/SkillsTab";
import { ThemePage } from "./pages/ThemePage";
import { UpdatesPage } from "./pages/UpdatesPage";
import { VoiceSettings } from "./pages/VoiceSettings";
import { SpeechSettings } from "./pages/SpeechSettings";
import { TalkSettings } from "../voice/Talk";
import { PhoneSettings } from "./pages/PhoneSettings";
import { SharingSettings } from "./pages/SharingSettings";
import { MapsSettings } from "../MapsSettings";
import { PartsPage } from "./pages/PartsPage";
import { StartSetting } from "./pages/StartSetting";
import { LanguageSetting } from "./pages/LanguageSetting";
import type { Place } from "./at";

interface Props {
  place: Place;
  settings: SettingsView;
  apps: AppInfo[];
  onSaved: (s: SettingsView) => void;
  /** onSaved as it is now: a skill changed tells it the settings again. */
  saved: RefObject<(s: SettingsView) => void>;
  onRestarted: (id: string) => void;
  onTheme: (t: Theme) => void;
  setNote: (s: string) => void;
}

export function PlacePages({ place, settings, apps, onSaved, saved, onRestarted, onTheme, setNote }: Props) {
  const { t } = useTranslation("settings");
  const brand = settings.theme.brand;
  return (
    <>
      {place === "usage" && (
        <>
          <p className="lead">{t("places.usage.about")}</p>
          <div className="box">
            <LimitsPanel brand={brand} />
          </div>
        </>
      )}
      {place === "search" && (
        <>
          <p className="lead">{t("search.lead")}</p>
          <div className="box">
            <SearxngPanel brand={brand} />
            <details className="fold">
              <summary>{t("search.what")}</summary>
              <span className="muted">{t("search.whatText", { brand })}</span>
            </details>
          </div>
        </>
      )}

      {place === "voice" && (
        <>
          <h2>{t("voice.input")}</h2>
          <VoiceSettings brand={brand} />
          <h2>{t("voice.readAloud")}</h2>
          <SpeechSettings />
        </>
      )}
      {place === "talk" && <TalkSettings onNote={setNote} />}

      {place === "apps" && (
        <AppsTab brand={brand} apps={apps} entries={settings.apps} onSaved={onSaved} onRestarted={onRestarted} />
      )}
      {place === "skills" && <SkillsTab brand={brand} onChanged={() => saved.current(settings)} />}
      {place === "accounts" && <AccountsTab brand={brand} apps={apps} />}
      {place === "editor" && (
        <>
          <p className="lead">{t("places.editor.about")}</p>
          <h2>{t("editor.saving")}</h2>
          <SaveSettings />
          <h2>{t("editor.breadcrumbs")}</h2>
          <BreadcrumbsSetting />
          <h2>{t("editor.colours")}</h2>
          <CodeThemeSettings />
          <h2>{t("editor.suggestions")}</h2>
          <AiSettings />
          <h2>{t("editor.sourceControl")}</h2>
          <GitSettings defaultModel={settings.ai.defaultModel} />
          <h2>{t("editor.snippets")}</h2>
          <SnippetSettings />
        </>
      )}
      {place === "keys" && <KeysTab />}
      {place === "lsp" && <LspTab />}
      {place === "phone" && <PhoneSettings onNote={setNote} />}
      {place === "sharing" && <SharingSettings onNote={setNote} />}
      {place === "maps" && <MapsSettings />}
      {place === "start" && (
        <StartSetting brand={brand} start={settings.start} apps={apps} onSaved={onSaved} onNote={setNote} />
      )}
      {place === "parts" && <PartsPage side={settings.side} brand={brand} onSaved={onSaved} onNote={setNote} />}
      {place === "language" && <LanguageSetting />}
      {place === "theme" && <ThemePage theme={settings.theme} onChange={onTheme} />}
      {place === "updates" && <UpdatesPage brand={brand} />}
    </>
  );
}
