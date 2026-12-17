// The apps' pages: one frame for each app opened so far, kept loaded behind the other views.
import type { AppInfo } from "../../shared/types";
import type { View } from "./types";
import type { Frame } from "./useFrame";

export function AppFrames({ apps, view, frames: of }: { apps: AppInfo[]; view: View; frames: Frame["frames"] }) {
  const { frames, frameRefs, sendTheme, setSilent } = of;
  return (
    <>
      {apps
        .filter((a) => frames[a.id] && a.frameUrl)
        .map((a) => {
          const key = frames[a.id].key;
          // (Its name as aria-label, not title: a title shows as the browser's tooltip wherever the pointer rests on the app.)
          return (
            <iframe
              key={`${a.id}-${key}`}
              className="frame"
              aria-label={a.name}
              hidden={!(view.kind === "app" && view.id === a.id)}
              ref={(el) => {
                frameRefs.current[a.id] = el;
              }}
              src={a.frameUrl + frames[a.id].go}
              onLoad={(e) => {
                sendTheme(e.currentTarget);
                setTimeout(() => setSilent((s) => ({ ...s, [a.id]: key })), 6000);
              }}
            />
          );
        })}
    </>
  );
}
