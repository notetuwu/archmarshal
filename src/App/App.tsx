// The frame around everything: the left bar, and next to it the page (FramePage.tsx), the terminal drawer and what
// opens over them. What every view shares is held by useFrame.ts.
import "./quiet.css";
import "./quiet-chat.css";
import "./side-motion.css";
import { Suspense, type CSSProperties } from "react";
import { CommandPalette } from "../CommandPalette";
import { MenuHost } from "../ContextMenu";
import { PictureViewer } from "../PictureView";
import { Pair } from "../phone/Pair";
import { FirstStart } from "../FirstStart";
import { IconPick } from "../IconPick";
import { InsideProject } from "../projects/inside";
import { Projects } from "../projects/runs";
import { TermDrawer } from "../term/Drawer";
import { SavedDialog } from "../term/Saved";
import { Games } from "./views";
import { useFrame, type Frame } from "./useFrame";
import { shows } from "../side";
import { useInside } from "./useInside";
import { FramePage } from "./FramePage";
import { FrameSidebar } from "./FrameSidebar";
import { PhoneFrame } from "./PhoneFrame";
import { TopBar } from "./TopBar";
import { hasWall, Wall } from "./Wall";

/** Where the person is, in a word: the project, the chat or the app shown. */
function placeOf(f: Frame, brand: string) {
  const { view } = f;
  const name =
    view.kind === "project"
      ? f.projects.shownProject?.name
      : view.kind === "chat"
        ? f.chats.find((c) => c.id === view.id)?.title
        : view.kind === "app"
          ? f.apps.find((a) => a.id === view.id)?.name
          : "";
  return name || brand;
}

export function App() {
  const f = useFrame();
  const inside = useInside(f);
  const { settings, terms } = f;
  if (f.locked) return <Pair />;
  if (!settings) return <TopBar place="" full={false} />;
  // A phone: its own page (phone/Phone.tsx), with the same chat.
  if (f.phone)
    return (
      <>
        <TopBar place="" full={false} />
        <PhoneFrame f={f} settings={settings} />
      </>
    );
  f.startable.current = settings.apps.filter((e) => e.enabled && e.start?.command).map((e) => e.url);
  return (
    <Projects.Provider value={f.projects.pj}>
      <Wall theme={settings.theme} />
      <TopBar
        place={placeOf(f, settings.theme.brand)}
        kind={f.view.kind}
        terminal={shows(settings.side, "terminals")}
      />
      <div
        className={`shell${f.layout.folded ? " narrow" : ""}${f.layout.folding ? " folding" : ""}${inside.on ? " inside" : ""}${inside.value.out ? " bar-back" : ""}${hasWall(settings.theme) ? " walled" : ""}`}
        style={{ "--side-w": inside.width } as CSSProperties}
      >
        <FrameSidebar f={f} settings={settings} />
        {f.games && (
          <Suspense fallback={null}>
            <Games onClose={() => f.setGames(false)} />
          </Suspense>
        )}
        <InsideProject.Provider value={inside.value}>
          <FramePage f={f} settings={settings} />
        </InsideProject.Provider>
        <TermDrawer
          folder={terms.termFolder}
          focus={terms.termFocus}
          secrets={terms.termSecrets}
          sessions={terms.termSessions}
          saved={terms.termSaved}
          onOpenSaved={terms.openSavedTerm}
          onNewSaved={() => terms.setSavedDlg({})}
          onSave={(tab) => terms.setSavedDlg({ entry: terms.termSaved.find((e) => e.id === tab.savedId), tab })}
        />
        {terms.savedDlg && (
          <SavedDialog
            entry={terms.savedDlg.entry}
            tab={terms.savedDlg.tab}
            hasSecret={!!terms.savedDlg.entry && terms.termSecrets.includes(terms.savedDlg.entry.id)}
            onSaved={terms.setTermSaved}
            onSecrets={terms.setTermSecrets}
            onClose={() => terms.setSavedDlg(null)}
          />
        )}
        <PictureViewer />
        <CommandPalette />
        <MenuHost />
        <IconPick />
        {!settings.side.asked && <FirstStart f={f} settings={settings} />}
      </div>
    </Projects.Provider>
  );
}
