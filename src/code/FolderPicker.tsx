// Picking the folder a chat in code mode works in: the trip planner's folder browser (its folder-picker.ts), for this
// computer's folders only, with the same look. The places down the left (home, Desktop, Documents…, the drives, and
// the folders used lately), the path along the top with Back and Up, and what's in the folder as a list (folders
// first, files greyed). A click selects a folder, a double-click (or its arrow, or Enter) goes into it. A click on the
// path's empty part turns it into a field to type or paste a path into. "New folder" makes one where you are.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { formatWhen } from "../i18n/format";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  ClipboardPaste,
  Clock,
  Cloud,
  CornerLeftUp,
  Download,
  File,
  FileText,
  Folder,
  FolderGit2,
  HardDrive,
  House,
  Images,
  Monitor,
  Plus,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import type { FolderList, Place } from "../../shared/code";
import { post } from "../api";
import { baseName, crumbsOf, fmtSize, getFolders, getPlaces } from "./files";

/** What the server adds to a folder's listing for the picker (shared/code.ts, "Added later"). */
type Listing = Omit<FolderList, "folders"> & {
  folders: { name: string; path: string; modified?: number }[];
  files?: { name: string; path: string; size?: number; modified?: number }[];
};
const placeIcon = (p: Place): LucideIcon =>
  p.kind === "home"
    ? House
    : p.kind === "drive"
      ? HardDrive
      : /^desktop$/i.test(p.name)
        ? Monitor
        : /^documents$/i.test(p.name)
          ? FileText
          : /^(pictures|photos)$/i.test(p.name)
            ? Images
            : /^downloads$/i.test(p.name)
              ? Download
              : /onedrive|dropbox|icloud|google drive/i.test(p.name)
                ? Cloud
                : Folder;
const same = (a: string, b: string) =>
  a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase();
const when = (ms?: number) => (ms ? formatWhen(ms) : "");

export function FolderPicker({
  start,
  recent,
  onPick,
  onClose,
}: {
  /** Where it opens (the folder in use), if anywhere. */ start?: string | null;
  recent: string[];
  onPick: (folder: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("code");
  const dialog = useRef<HTMLDialogElement>(null),
    listRef = useRef<HTMLDivElement>(null),
    pathRef = useRef<HTMLDivElement>(null),
    seq = useRef(0);
  const [places, setPlaces] = useState<Place[]>([]);
  /** The folder we're in ("": the list of places; null: not known yet), and where we were before (for Back). */
  const [at, setAt] = useState<string | null>(null),
    atRef = useRef<string | null>(null);
  const [back, setBack] = useState<string[]>([]);
  const [list, setList] = useState<Listing | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  /** The path is being typed (the text), instead of shown as the folders down to here. */
  const [typing, setTyping] = useState<string | null>(null);
  const [typeError, setTypeError] = useState("");
  /** A new folder's name is being typed. */
  const [naming, setNaming] = useState(false);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    listRef.current?.focus();
  }, []);
  // A long path shows its end: where you are.
  useEffect(() => {
    const el = pathRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [at, typing]);

  const read = useCallback((path: string) => getFolders(path, true) as Promise<Listing>, []);
  const go = useCallback(
    (path: string, remember = true) => {
      const was = atRef.current;
      if (remember && was != null && was !== path) setBack((b) => [...b, was]);
      atRef.current = path;
      setAt(path);
      setSelected("");
      setTyping(null);
      setTypeError("");
      setError("");
      setList(null);
      setNaming(false);
      const mine = ++seq.current;
      if (!path) return;
      read(path)
        .then((r) => {
          if (mine === seq.current) {
            setList(r);
            if (r.path) {
              atRef.current = r.path;
              setAt(r.path);
            }
          }
        })
        .catch((e) => {
          if (mine === seq.current) setError((e as Error).message);
        });
    },
    [read],
  );
  // The places, then the first list: the folder in use, else home.
  useEffect(() => {
    let on = true;
    getPlaces()
      .catch(() => [] as Place[])
      .then((p) => {
        if (on) {
          setPlaces(p);
          go(start || p.find((x) => x.kind === "home")?.path || p[0]?.path || "", false);
        }
      });
    return () => {
      on = false;
    };
  }, [start, go]);

  const folders =
    at === ""
      ? places.map((p) => ({ name: p.name, path: p.path, modified: undefined as number | undefined, place: p }))
      : (list?.folders || []).map((f) => ({ ...f, place: undefined as Place | undefined }));
  const files = at === "" ? [] : list?.files || [];
  const target = selected || at || "";
  const crumbs = at ? crumbsOf(at) : [];
  const up = () => {
    if (at) go(list?.parent ?? (crumbs.length > 1 ? crumbs[crumbs.length - 2].path : ""));
  };
  const goBack = () => {
    const prev = back[back.length - 1];
    if (prev == null) return;
    setBack((b) => b.slice(0, -1));
    go(prev, false);
  };
  // Which place on the left is lit: the one this folder is in (the longest place path it starts with).
  const lit = at
    ? places
        .filter((p) => at.toLowerCase().startsWith(p.path.toLowerCase()))
        .sort((a, b) => b.path.length - a.path.length)[0]?.path
    : "";
  const choose = () => {
    if (target) {
      onPick(target);
      dialog.current?.close();
    }
  };
  /** A typed or pasted path: goes there if it's a folder, else says so under the field. */
  const goTyped = (text: string) => {
    const path = text.trim().replace(/^"|"$/g, "");
    if (!path) return setTyping(null);
    setTypeError("");
    read(path)
      .then(() => go(path))
      .catch((e) => setTypeError((e as Error).message || t("folderPicker.notFound")));
  };
  const paste = async () => {
    let text = "";
    try {
      text = (await navigator.clipboard.readText()).trim();
    } catch {
      /* not allowed: typed instead */
    }
    if (text) {
      setTyping(text);
      goTyped(text);
    } else setTyping(at || "");
  };
  const makeFolder = async (name: string) => {
    setNaming(false);
    if (!name.trim() || !at) return;
    try {
      const made = await post<{ path: string }>("/api/code/mkdir", { path: at, name: name.trim() });
      const r = await read(at);
      setList(r);
      setSelected(made.path);
      requestAnimationFrame(() => listRef.current?.querySelector(".sel")?.scrollIntoView({ block: "nearest" }));
    } catch (e) {
      setError(t("fileTree.newFolder.error", { name: name.trim(), error: (e as Error).message }));
    }
    listRef.current?.focus();
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.target !== listRef.current) return;
    const i = folders.findIndex((f) => f.path === selected);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = folders[Math.max(0, Math.min(folders.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
      if (next) {
        setSelected(next.path);
        requestAnimationFrame(() => listRef.current?.querySelector(".sel")?.scrollIntoView({ block: "nearest" }));
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (i >= 0) go(folders[i].path);
      else choose();
    } else if (e.key === "Backspace" && at) {
      e.preventDefault();
      up();
    }
  };

  return createPortal(
    <dialog
      ref={dialog}
      className="dialog cs-dp"
      onClose={onClose}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === dialog.current) dialog.current?.close();
      }}
    >
      <div className="dp-head">
        <div>
          <h3>{t("folderPicker.title")}</h3>
          <p>{t("folderPicker.lead")}</p>
        </div>
        <button
          type="button"
          className="icon-btn"
          title={t("common:actions.closeEscTip")}
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
      </div>
      <div className="dp-main">
        <nav className="dp-places">
          <div className="dp-group">
            <Monitor /> {t("folderPicker.computer")}
          </div>
          {places.map((p) => {
            const Icon = placeIcon(p);
            return (
              <button
                type="button"
                key={p.path}
                className={p.path === lit ? "on" : ""}
                title={p.path}
                onClick={() => go(p.path)}
              >
                <Icon />
                <span>{p.name}</span>
              </button>
            );
          })}
          {recent.length > 0 && (
            <div className="dp-group">
              <Clock /> {t("folderPicker.recent")}
            </div>
          )}
          {recent.slice(0, 8).map((r) => (
            <button type="button" key={r} className={at && same(at, r) ? "on" : ""} title={r} onClick={() => go(r)}>
              <Folder />
              <span>{baseName(r)}</span>
            </button>
          ))}
        </nav>
        <div className="dp-pane">
          <div className="dp-bar">
            <button
              type="button"
              className="icon-btn"
              title={t("common:actions.back")}
              disabled={!back.length}
              onClick={goBack}
            >
              <ArrowLeft />
            </button>
            <button type="button" className="icon-btn" title={t("folderPicker.up")} disabled={!at} onClick={up}>
              <CornerLeftUp />
            </button>
            {typing != null ? (
              <input
                className={`dp-path dp-type${typeError ? " bad" : ""}`}
                autoFocus
                spellCheck={false}
                aria-label={t("folderPicker.pathAria")}
                placeholder={t("folderPicker.pathPlaceholder")}
                value={typing}
                onChange={(e) => {
                  setTyping(e.target.value);
                  setTypeError("");
                }}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={() => {
                  if (!typeError) setTyping(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.stopPropagation();
                    goTyped(typing);
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setTyping(null);
                    setTypeError("");
                    listRef.current?.focus();
                  }
                }}
              />
            ) : (
              <div
                className="dp-path"
                ref={pathRef}
                title={t("folderPicker.pathTip")}
                onClick={(e) => {
                  if (e.target === e.currentTarget) setTyping(at || "");
                }}
              >
                <button
                  type="button"
                  className={at ? "" : "on"}
                  onClick={() => {
                    if (at) go("");
                  }}
                >
                  <Monitor />
                  {t("folderPicker.computer")}
                </button>
                {crumbs.map((c, i) => (
                  <span key={c.path}>
                    <span className="dp-sep">›</span>
                    <button
                      type="button"
                      className={i === crumbs.length - 1 ? "on" : ""}
                      title={c.path}
                      onClick={() => {
                        if (i < crumbs.length - 1) go(c.path);
                      }}
                    >
                      {c.name}
                    </button>
                  </span>
                ))}
              </div>
            )}
            <button type="button" className="btn" title={t("folderPicker.pasteTip")} onClick={paste}>
              <ClipboardPaste /> {t("folderPicker.paste")}
            </button>
            <button
              type="button"
              className="btn"
              disabled={!at || !list}
              onClick={() => {
                setNaming(true);
                listRef.current?.scrollTo({ top: 0 });
              }}
            >
              <Plus /> {t("folderPicker.newFolder")}
            </button>
          </div>
          {typeError && (
            <div className="dp-type-error">
              <TriangleAlert /> {typeError}
            </div>
          )}
          <div className="dp-cols">
            <span>{t("folderPicker.cols.name")}</span>
            <span>{t("folderPicker.cols.modified")}</span>
            <span>{t("folderPicker.cols.size")}</span>
          </div>
          <div
            className="dp-list"
            ref={listRef}
            tabIndex={0}
            role="listbox"
            aria-label={t("folderPicker.listAria")}
            onKeyDown={keys}
          >
            {naming && (
              <div className="dp-row">
                <span className="dp-name">
                  <Folder />
                  <input
                    className="dp-new"
                    autoFocus
                    spellCheck={false}
                    aria-label={t("folderPicker.newNameAria")}
                    placeholder={t("folderPicker.newFolder")}
                    onBlur={(e) => makeFolder(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Enter") {
                        e.preventDefault();
                        e.currentTarget.blur();
                      }
                      if (e.key === "Escape") {
                        e.preventDefault();
                        e.currentTarget.value = "";
                        e.currentTarget.blur();
                      }
                    }}
                  />
                </span>
                <span />
                <span />
              </div>
            )}
            {error ? (
              <p className="dp-msg warn">
                <TriangleAlert /> {error}
              </p>
            ) : at === null || (at !== "" && !list) ? (
              <p className="dp-msg">{t("folderPicker.loading")}</p>
            ) : !folders.length && !files.length && !naming ? (
              <p className="dp-msg">{at ? t("folderPicker.empty") : t("folderPicker.noPlaces")}</p>
            ) : (
              <>
                {folders.map((f) => {
                  const Icon = f.place ? placeIcon(f.place) : Folder;
                  return (
                    <div
                      key={f.path}
                      role="option"
                      aria-selected={f.path === selected}
                      className={`dp-row${f.path === selected ? " sel" : ""}`}
                      title={f.path}
                      onClick={() => setSelected(f.path)}
                      onDoubleClick={() => go(f.path)}
                    >
                      <span className="dp-name">
                        <Icon />
                        <span>{f.name}</span>
                      </span>
                      <span>{when(f.modified)}</span>
                      <span>
                        <button
                          type="button"
                          className="dp-go"
                          tabIndex={-1}
                          title={t("folderPicker.openTip", { name: f.name })}
                          onClick={(e) => {
                            e.stopPropagation();
                            go(f.path);
                          }}
                        >
                          <ChevronRight />
                        </button>
                      </span>
                    </div>
                  );
                })}
                {files.map((f) => (
                  <div key={f.path} className="dp-row file" title={f.path}>
                    <span className="dp-name">
                      <File />
                      <span>{f.name}</span>
                    </span>
                    <span>{when(f.modified)}</span>
                    <span>{f.size != null ? fmtSize(f.size) : ""}</span>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      </div>
      <div className="dp-foot">
        <span className="dp-sel">
          {target ? (
            <>
              <Folder />
              <span className="dp-sel-name" title={target}>
                {target}
              </span>
              {!selected && list?.git && (
                <span className="dp-tag" title={t("folderPicker.gitTip")}>
                  <FolderGit2 /> git
                </span>
              )}
            </>
          ) : (
            <span className="dp-hint">{t("folderPicker.hint")}</span>
          )}
        </span>
        <span className="dp-acts">
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>
            {t("common:actions.cancel")}
          </button>
          <button type="button" className="btn primary" disabled={!target} onClick={choose}>
            <Check /> {t("folderPicker.open")}
          </button>
        </span>
      </div>
    </dialog>,
    document.body,
  );
}
