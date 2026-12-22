// Drive (server/drive/): folders on this computer as a file explorer, part of Archmarshal like Mail. The frame of an
// app's page (docs/ui.md): the drives and pinned folders as a tree in the left bar, the folder's contents beside it.
// Here: what its parts share (where you are and the way back, uploads, toasts, the drives), and files dropped anywhere
// on it going into the folder on screen. Loaded when first opened, kept behind the other views after.
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DrivePlace, DriveState } from "../../../shared/drive";
import { get } from "../api";
import { DriveCtx, type Shared } from "../context";
import { DriveSettings } from "../DriveSettings";
import { Files } from "../Files";
import { GUEST } from "../guest";
import { Side } from "../Side";
import { DropVeil, Toasts, type Toast } from "./Overlays";
import { useFileDrop } from "./useFileDrop";
import { useUpload } from "./useUpload";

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
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [settings, setSettings] = useState(false);
  const [side, setSide] = useState(false);
  const [version, setVersion] = useState(0);
  const [canUpload, setCanUpload] = useState(!GUEST);
  const theirs = GUEST || !!state?.drives.find((d) => d.id === sel.drive)?.shared;
  const mayDrop = useRef(!GUEST);
  mayDrop.current = canUpload;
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
  const { uploading, uploadInto } = useUpload(sel, toast, changed);
  const dragging = useFileDrop(hidden, mayDrop, uploadInto);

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
    theirs,
  };
  return (
    <div className="dv" hidden={hidden}>
      {!shared ? (
        <div className="empty">{down ? t("notAnswering", { error: down }) : t("loading")}</div>
      ) : (
        <DriveCtx.Provider value={shared}>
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
        </DriveCtx.Provider>
      )}
      {(dragging || uploading) && <DropVeil uploading={uploading} />}
      {toasts.length > 0 && <Toasts toasts={toasts} />}
    </div>
  );
}
