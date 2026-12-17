// The apps' pages: one frame for each app opened so far, kept loaded behind the other views until it has been out of
// sight for a while (useFrameSleep.ts); then it's loaded again when shown.
import type { AppInfo } from "../../shared/types";
import type { View } from "./types";
import type { Frame } from "./useFrame";
import { useFrameSleep } from "./useFrameSleep";

export function AppFrames({ apps, view, frames: of }: { apps: AppInfo[]; view: View; frames: Frame["frames"] }) {
  const { frames, frameRefs, sendTheme, setSilent, activity } = of;
  const withFrame = apps.filter((a) => frames[a.id] && a.frameUrl);
  const shown = view.kind === "app" ? view.id : "";
  const asleep = useFrameSleep(
    withFrame.map((a) => a.id),
    shown,
    (id) => activity.byApp[id]?.state === "running",
  );
  return (
    <>
      {withFrame
        .filter((a) => !asleep.has(a.id))
        .map((a) => {
          const key = frames[a.id].key;
          // (Its name as aria-label, not title: a title shows as the browser's tooltip wherever the pointer rests on the app.)
          return (
            <iframe
              key={`${a.id}-${key}`}
              className="frame"
              aria-label={a.name}
              hidden={shown !== a.id}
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
