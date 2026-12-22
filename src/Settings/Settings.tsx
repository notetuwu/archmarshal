// Settings: a window over the page, with its places down the left (models on this computer, models over the internet,
// usage, how the chat answers, web search, apps, accounts, the look). Shared by every app: one opened inside uses these
// models and keys instead of its own. Everything is saved as it's changed; there is no Save button to forget.
import { useEffect, useRef, useState } from "react";
import type { Theme } from "../../shared/theme";
import type { AppInfo, CloudId, ModelList, SettingsView } from "../../shared/types";
import { setOverlays } from "../appViews";
import type { Local, Place, SettingsAt } from "./at";
import { ChatPage } from "./ChatPage";
import { CloudPage } from "./CloudPage";
import { LocalLinks } from "./LocalLinks";
import { LocalPages } from "./LocalPages";
import { PLACES } from "./places";
import { PlacePages } from "./PlacePages";
import type { Draft } from "./ServerForm";
import { SettingsHead } from "./SettingsHead";
import { SettingsNav } from "./SettingsNav";
import { useAiSaving } from "./useAiSaving";

interface Props {
  at: SettingsAt;
  settings: SettingsView;
  models: ModelList;
  apps: AppInfo[];
  onSaved: (s: SettingsView) => void;
  onModels: () => void;
  onRestarted: (id: string) => void;
  onTheme: (t: Theme) => void;
  onClose: () => void;
}

export function Settings({ at, settings, models, apps, onSaved, onModels, onRestarted, onTheme, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [place, setPlace] = useState<Place>(at.place);
  const [local, setLocal] = useState<Local>(at.local || "");
  // (Which page is open, for what a turn tells the model of where the person is: appViews.ts.)
  useEffect(() => {
    setOverlays({ settings: PLACES.find((p) => p.id === place)?.name || place });
  }, [place]);
  useEffect(() => () => setOverlays({ settings: "" }), []);
  const [find, setFind] = useState("");
  const saving = useAiSaving(settings, onSaved);
  const { ai, change, send, saved, note, setNote } = saving;
  const brand = settings.theme.brand;
  const body = useRef<HTMLDivElement>(null);
  const go = (to: SettingsAt) => {
    setPlace(to.place);
    setLocal(to.local || "");
    setFind("");
    body.current?.scrollTo(0, 0);
  };

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  // ---- Keys and servers (kept here, so what's typed stays while another place is looked at) ----
  const [keys, setKeys] = useState<Partial<Record<CloudId, string>>>({});
  /** The server being written or changed (null: none); a new one has no saved twin yet. */
  const [draft, setDraft] = useState<Draft | null>(null);

  return (
    <dialog
      ref={dialog}
      className="dialog settings"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current?.close();
      }}
    >
      <div className="set-win">
        <SettingsNav find={find} setFind={setFind} place={place} brand={brand} go={go} />
        <div className="set-main">
          <SettingsHead
            place={place}
            local={local}
            note={note}
            go={go}
            onModels={onModels}
            onClose={() => dialog.current?.close()}
          />
          <div className="set-body" ref={body}>
            {place === "local" && !local && (
              <LocalLinks
                models={models}
                servers={settings.ai.servers}
                ai={ai}
                change={change}
                strataModel={settings.ai.strataModel.split("/")[1] || ""}
                basaltModel={settings.ai.basaltLast}
                gamesOn={settings.games.on}
                go={go}
              />
            )}
            {place === "local" && local && (
              <LocalPages
                local={local}
                saving={saving}
                settings={settings}
                models={models}
                onSaved={onSaved}
                onModels={onModels}
              />
            )}
            {place === "cloud" && (
              <CloudPage
                settings={settings}
                saving={saving}
                models={models}
                send={send}
                keys={keys}
                setKeys={setKeys}
                draft={draft}
                setDraft={setDraft}
              />
            )}
            {place === "chat" && <ChatPage ai={ai} change={change} models={models} brand={brand} setNote={setNote} />}
            <PlacePages
              place={place}
              settings={settings}
              apps={apps}
              onSaved={onSaved}
              saved={saved}
              onRestarted={onRestarted}
              onTheme={onTheme}
              setNote={setNote}
            />
          </div>
        </div>
      </div>
    </dialog>
  );
}
