// Drive's viewer: pictures, videos, PDFs and text, beside the file list (the list makes room, the divider drags) or
// in a window over the page; its head switches between the two. Text sits at the left edge, Markdown is drawn as the
// chat draws it, and either can be edited and saved. The arrow keys (and a swipe) step through the folder's own.
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { fileUrl, q, send } from "../api";
import { useDrive } from "../context";
import { GUEST } from "../guest";
import { MarkdownText } from "./MarkdownText";
import type { ViewItem } from "./types";
import { useViewerText } from "./useViewerText";
import { ViewerHead } from "./ViewerHead";

const isMd = (name: string) => /\.(md|mdx|markdown)$/i.test(name);

export function Viewer({
  drive,
  items,
  index,
  beside,
  onClose,
  onBeside,
  onSaved,
}: {
  drive: string;
  items: ViewItem[];
  index: number;
  beside: boolean;
  onClose: () => void;
  onBeside: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation("drive");
  const { toast, active } = useDrive();
  const [at, setAt] = useState(index);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const box = useRef<HTMLDialogElement>(null),
    touch = useRef<{ x: number; y: number } | null>(null);
  const item = items[at];
  useEffect(() => setAt(index), [index, items]);
  useEffect(() => {
    if (!beside && box.current && !box.current.open) {
      box.current.showModal();
      box.current.focus();
    }
  }, [beside]);
  const step = useCallback(
    (d: number) => {
      if (!editing) setAt((a) => Math.min(items.length - 1, Math.max(0, a + d)));
    },
    [items.length, editing],
  );
  useEffect(() => {
    if (!active) return;
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("textarea, input")) return;
      if (e.key === "ArrowRight") step(1);
      else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "Escape" && beside && !editing) onClose();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [step, beside, editing, onClose, active]);
  const { text, setText, bad } = useViewerText(drive, item, () => setEditing(false));
  if (!item) return null;

  const save = () => {
    const cut = item.path.lastIndexOf("/");
    send(`/write${q(drive)}`, {
      dir: cut < 0 ? "" : item.path.slice(0, cut),
      name: item.path.slice(cut + 1),
      content: draft,
      create: false,
    }).then(
      () => {
        toast(t("act.saved", { name: item.name }));
        setEditing(false);
        setText(draft);
        onSaved();
      },
      (e) => toast((e as Error).message, true),
    );
  };
  const head = (
    <ViewerHead
      item={item}
      at={at}
      count={items.length}
      editing={editing}
      canEdit={item.kind === "text" && !GUEST && text !== null && !bad}
      beside={beside}
      onStep={step}
      onEdit={() => {
        setDraft(text!);
        setEditing(true);
      }}
      onSave={save}
      onCancel={() => setEditing(false)}
      onBeside={onBeside}
      onClose={onClose}
    />
  );
  const body = (
    <div
      className={`dv-view${item.kind === "text" ? " text" : ""}`}
      onTouchStart={(e) => {
        const p = e.touches[0];
        touch.current = { x: p.clientX, y: p.clientY };
      }}
      onTouchEnd={(e) => {
        const s = touch.current;
        touch.current = null;
        const p = e.changedTouches[0];
        if (s && Math.abs(p.clientX - s.x) > 60 && Math.abs(p.clientX - s.x) > Math.abs(p.clientY - s.y) * 1.5)
          step(p.clientX < s.x ? 1 : -1);
      }}
    >
      {editing ? (
        <textarea
          className="dv-edit"
          value={draft}
          spellCheck={false}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
              e.preventDefault();
              save();
            }
          }}
        />
      ) : item.kind === "image" ? (
        <img src={fileUrl(drive, item.path)} alt={item.name} />
      ) : item.kind === "video" ? (
        <video key={item.path} src={fileUrl(drive, item.path)} controls autoPlay />
      ) : item.kind === "pdf" ? (
        <iframe src={fileUrl(drive, item.path)} title={item.name} />
      ) : bad ? (
        <div className="empty">{t("viewer.unreadable")}</div>
      ) : text === null ? (
        <div className="empty">{t("loading")}</div>
      ) : isMd(item.name) ? (
        <MarkdownText text={text} />
      ) : (
        <pre className="dv-text">{text}</pre>
      )}
    </div>
  );
  if (beside)
    return (
      <div className="dv-viewer">
        <div className="dv-viewer-head">{head}</div>
        {body}
      </div>
    );
  return (
    <dialog
      ref={box}
      tabIndex={-1}
      className="dialog dv-window"
      onCancel={(e) => {
        if (editing) e.preventDefault();
        else onClose();
      }}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === box.current) onClose();
      }}
    >
      <div className="dv-viewer">
        <div className="dv-viewer-head">{head}</div>
        {body}
      </div>
    </dialog>
  );
}
