// Picking an icon for an app (right-click it in the left bar, or Settings → Apps) or a project (its menu in the left
// bar; a project has a colour too): one of the page's own icons, a picture of the person's (made small here,
// server/src/http_api/app_icons.rs keeps it), or the usual one again. Asked for with pickIcon(app) or
// pickProjectIcon(p, …) from anywhere; drawn once, by the App.
import { ImageUp, RotateCcw, X } from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { ProjectSummary } from "../shared/projects";
import type { AppInfo } from "../shared/types";
import { api, post, put } from "./api";
import { IconColour } from "./IconColour";
import { AppIcon, ICON_NAMES } from "./icons";
import { serverSettingsChanged } from "./ownSettings";

/** What an icon is picked for: what it wears now, and how that's kept. */
interface For {
  id: string;
  name: string;
  icon?: string;
  /** The words for the usual icon. */
  usual: "own" | "folder";
  wear: (icon: string) => Promise<unknown>;
  color?: string;
  paint?: (color: string) => Promise<unknown>;
}
let now: For | null = null;
const hear = new Set<() => void>();
const show = (a: For | null) => {
  now = a;
  for (const f of hear) f();
};
export const pickIcon = (a: AppInfo) =>
  show({
    id: a.id,
    name: a.name,
    icon: a.icon,
    usual: "own",
    wear: (icon) => put("/api/settings", { side: { icons: { [a.id]: icon } } }).then(serverSettingsChanged),
  });
export const pickProjectIcon = (p: ProjectSummary, changed: () => void) => {
  const save = (b: { icon?: string; color?: string }) =>
    api(`/api/projects/${p.id}`, { method: "PATCH", body: JSON.stringify(b) }).then(changed);
  show({
    id: p.id,
    name: p.name,
    icon: p.icon,
    usual: "folder",
    wear: (icon) => save({ icon }),
    color: p.color || "",
    paint: (color) => save({ color }),
  });
};

/** A picture cut square from its middle, at 128 pixels, as a PNG. */
async function small(file: File) {
  const pic = await createImageBitmap(file),
    side = Math.min(pic.width, pic.height),
    canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const g = canvas.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(pic, (pic.width - side) / 2, (pic.height - side) / 2, side, side, 0, 0, 128, 128);
  return canvas.toDataURL("image/png");
}

function Dialog({ of }: { of: For }) {
  const { t } = useTranslation("common");
  const box = useRef<HTMLDialogElement>(null),
    file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState(""),
    [icon, setIcon] = useState(of.icon || ""),
    [color, setColor] = useState(of.color || "");
  useEffect(() => box.current?.showModal(), []);
  const failed = (e: unknown) => setError((e as Error).message);
  // (A project's window stays, for its colour.)
  const wear = (to: string) =>
    of.wear(to).then(() => {
      setIcon(to);
      setError("");
      if (!of.paint) box.current?.close();
    });
  const paint = (to: string) => {
    setColor(to);
    of.paint?.(to).catch(failed);
  };
  const upload = async (f: File) => {
    try {
      await wear((await post<{ icon: string }>("/api/app-icons", { data: await small(f) })).icon);
    } catch {
      setError(t("iconPick.unreadable"));
    }
  };
  return (
    <dialog
      ref={box}
      className="dialog"
      onClose={() => show(null)}
      onClick={(e) => {
        if (e.target === e.currentTarget) box.current?.close();
      }}
    >
      <div className="dialog-in">
        <div className="dialog-head">
          <h3>{t("iconPick.title", { name: of.name })}</h3>
          <button
            type="button"
            className="icon-btn"
            title={t("actions.closeEscTip")}
            onClick={() => box.current?.close()}
          >
            <X />
          </button>
        </div>
        {of.paint && <IconColour value={color} onPick={paint} />}
        <div className="icon-pick" style={color ? ({ "--icon-ink": color } as CSSProperties) : undefined}>
          {ICON_NAMES.map((n) => (
            <button
              key={n}
              type="button"
              className={icon === n ? "on" : ""}
              aria-label={n}
              onClick={() => wear(n).catch(failed)}
            >
              <AppIcon name={n} />
            </button>
          ))}
        </div>
        {error && <span className="warn">{error}</span>}
        <div className="dialog-foot">
          <button type="button" className="btn" onClick={() => wear("").catch(failed)}>
            <RotateCcw /> {t(`iconPick.${of.usual}`)}
          </button>
          <button type="button" className="btn primary" onClick={() => file.current?.click()}>
            <ImageUp /> {t("iconPick.picture")}
          </button>
          <input
            ref={file}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void upload(f);
            }}
          />
        </div>
      </div>
    </dialog>
  );
}
export function IconPick() {
  const of = useSyncExternalStore(
    (f) => {
      hear.add(f);
      return () => void hear.delete(f);
    },
    () => now,
  );
  return of && <Dialog key={of.id} of={of} />;
}
