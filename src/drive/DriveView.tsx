// Drive (server/drive/): folders on this computer as a file explorer, part of Archmarshal like Mail. The frame of an
// app's page (docs/ui.md): the drives and pinned folders as a tree in the left bar, the folder's contents beside it.
// Here: what its parts share (where you are and the way back, uploads, toasts, the drives), and files dropped anywhere
// on it going into the folder on screen. Loaded when first opened, kept behind the other views after.
import { Check, TriangleAlert, Upload } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DrivePlace, DriveState } from "../../shared/drive";
import { get, upload } from "./api";
import { DriveSettings } from "./DriveSettings";
import { Files } from "./Files";
import { GUEST } from "./guest";
import { Side } from "./Side";

interface Shared {
  state: DriveState;
  sel: DrivePlace;
  go: (p: DrivePlace) => void;
  up: () => void;
  back: () => void;
  fwd: () => void;
  canBack: boolean;
  canFwd: boolean;
  toast: (text: string, warn?: boolean) => void;
  uploadInto: (files: FileList | File[]) => Promise<void>;
  /** Counts up whenever files changed: what's shown reads again. */
  version: number;
  changed: () => void;
  refresh: () => void;
  openSettings: () => void;
  openSide: () => void;
  /** Drive is on screen: its keys work only then. */
  active: boolean;
  /** Files may be uploaded into the folder on screen: always the owner's; a guest's where their share allows it
   *  (the folder's listing says so, Files.tsx). */
  canUpload: boolean;
  setCanUpload: (v: boolean) => void;
}
const Ctx = createContext<Shared>(null!);
export const useDrive = () => useContext(Ctx);

export function DriveView({ hidden }: { hidden: boolean }) {
  const { t } = useTranslation("drive");
  const [state, setState] = useState<DriveState | null>(null);
  const [down, setDown] = useState("");
  const [sel, setSel] = useState<DrivePlace>(() => {
    try {
      return JSON.parse(localStorage.getItem("drive-place") || "") as DrivePlace;
    } catch {
      return { drive: "", rel: "" };
    }
  });
  const [hist, setHist] = useState<DrivePlace[]>([]);
  const [at, setAt] = useState(-1);
  const [toasts, setToasts] = useState<{ id: number; text: string; warn: boolean }[]>([]);
  const [settings, setSettings] = useState(false);
  const [side, setSide] = useState(false);
  const [uploading, setUploading] = useState<{ label: string; frac: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [version, setVersion] = useState(0);
  const [canUpload, setCanUpload] = useState(!GUEST);
  const mayDrop = useRef(!GUEST);
  mayDrop.current = canUpload;
  const drags = useRef(0);

  const refresh = useCallback(() => {
    get<DriveState>("/state")
      .then((s) => {
        setState(s);
        setDown("");
        setSel((cur) =>
          cur.drive && s.drives.some((d) => d.id === cur.drive)
            ? cur
            : s.drives.length
              ? { drive: s.drives[0].id, rel: "" }
              : { drive: "", rel: "" },
        );
      })
      .catch((e) => setDown((e as Error).message));
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  useEffect(() => {
    if (sel.drive) localStorage.setItem("drive-place", JSON.stringify(sel));
  }, [sel]);
  const changed = useCallback(() => setVersion((v) => v + 1), []);
  const toast = useCallback((text: string, warn = false) => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x.slice(-2), { id, text, warn }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), warn ? 9000 : 4000);
  }, []);

  const go = useCallback(
    (p: DrivePlace) => {
      setSel(p);
      setSide(false);
      setHist((h) => [...h.slice(0, at + 1), p].slice(-60));
      setAt((i) => Math.min(i + 1, 59));
    },
    [at],
  );
  const jump = (dir: 1 | -1) => {
    const next = at + dir;
    if (next < 0 || next >= hist.length) return;
    setAt(next);
    setSel(hist[next]);
  };
  const up = () => {
    const parts = sel.rel.split("/").filter(Boolean);
    parts.pop();
    go({ drive: sel.drive, rel: parts.join("/") });
  };

  // Files go up four at a time (a holiday's photos are hundreds), with one bar for all of them by their bytes, and one
  // word at the end — how many went up, and what didn't — instead of one for each.
  const uploadInto = useCallback(
    async (files: FileList | File[]) => {
      const all = Array.from(files);
      if (!all.length || !sel.drive) return;
      const { drive, rel } = sel;
      const total = all.reduce((n, f) => n + f.size, 0) || 1;
      const sentOf = new Map<File, number>();
      const failed: string[] = [];
      let finished = 0,
        next = 0;
      const show = () =>
        setUploading({
          label:
            all.length === 1
              ? t("drop.uploading", { name: all[0].name })
              : t("drop.uploadingMany", { done: finished, count: all.length }),
          frac: [...sentOf.values()].reduce((a, b) => a + b, 0) / total,
        });
      show();
      const worker = async () => {
        while (next < all.length) {
          const file = all[next++];
          try {
            await upload(drive, rel, file, (frac) => {
              sentOf.set(file, frac * file.size);
              show();
            });
          } catch (e) {
            failed.push(t("act.uploadFailed", { name: file.name, error: (e as Error).message }));
          }
          sentOf.set(file, file.size);
          finished++;
          show();
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, all.length) }, worker));
      setUploading(null);
      const ok = all.length - failed.length;
      if (ok) toast(all.length === 1 ? t("act.uploaded", { name: all[0].name }) : t("act.uploadedMany", { count: ok }));
      if (failed.length)
        toast(
          failed.length === 1 ? failed[0] : t("act.uploadFailedSome", { count: failed.length, first: failed[0] }),
          true,
        );
      changed();
    },
    [sel, toast, changed, t],
  );

  // Files dropped on Drive go into the folder on screen (not while it's out of sight).
  useEffect(() => {
    if (hidden) return;
    const has = (e: DragEvent) => mayDrop.current && Array.from(e.dataTransfer?.types || []).includes("Files");
    const enter = (e: DragEvent) => {
      if (has(e)) {
        drags.current++;
        setDragging(true);
      }
    };
    const leave = () => {
      drags.current = Math.max(0, drags.current - 1);
      if (!drags.current) setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (has(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!has(e)) return;
      e.preventDefault();
      drags.current = 0;
      setDragging(false);
      if (e.dataTransfer?.files.length) void uploadInto(e.dataTransfer.files);
    };
    addEventListener("dragenter", enter);
    addEventListener("dragleave", leave);
    addEventListener("dragover", over);
    addEventListener("drop", drop);
    return () => {
      removeEventListener("dragenter", enter);
      removeEventListener("dragleave", leave);
      removeEventListener("dragover", over);
      removeEventListener("drop", drop);
    };
  }, [uploadInto, hidden]);

  const shared: Shared | null = state && {
    state,
    sel,
    go,
    up,
    back: () => jump(-1),
    fwd: () => jump(1),
    canBack: at > 0,
    canFwd: at < hist.length - 1,
    toast,
    uploadInto,
    version,
    changed,
    refresh,
    openSettings: () => setSettings(true),
    openSide: () => setSide(true),
    active: !hidden,
    canUpload,
    setCanUpload,
  };
  return (
    <div className="dv" hidden={hidden}>
      {!shared ? (
        <div className="empty">{down ? t("notAnswering", { error: down }) : t("loading")}</div>
      ) : (
        <Ctx.Provider value={shared}>
          {!state!.drives.length ? (
            GUEST ? (
              <div className="empty dv-none">{t("guest.nothing")}</div>
            ) : (
              <div className="empty dv-none">
                {t("noDrives")}
                <br />
                <button type="button" className="btn primary" onClick={() => setSettings(true)}>
                  {t("addDrive")}
                </button>
              </div>
            )
          ) : (
            <div className="app dv-app">
              <nav className={`app-nav dv-nav${side ? " open" : ""}`}>
                <Side />
              </nav>
              <main className="app-main">
                <Files />
              </main>
              {side && <div className="dv-away" onClick={() => setSide(false)} />}
            </div>
          )}
          {settings && !GUEST && <DriveSettings onClose={() => setSettings(false)} />}
        </Ctx.Provider>
      )}
      {(dragging || uploading) && (
        <div className="dv-veil">
          <div>
            {uploading ? (
              <>
                <b>{uploading.label}</b>
                <span className="dv-track">
                  <i style={{ width: `${Math.round(uploading.frac * 100)}%` }} />
                </span>
              </>
            ) : (
              <>
                <Upload />
                <b>{t("drop.title")}</b>
                <span>{t("drop.into")}</span>
              </>
            )}
          </div>
        </div>
      )}
      {toasts.length > 0 && (
        <div className="toasts" role="status">
          {toasts.map((x) => (
            <div key={x.id} className={`toast${x.warn ? " warn" : ""}`}>
              {x.warn ? <TriangleAlert /> : <Check />}
              <span>{x.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
