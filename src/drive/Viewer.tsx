// Drive's viewer: pictures, videos, PDFs and text, beside the file list (the list makes room, the divider drags) or
// in a window over the page; its head switches between the two. Text sits at the left edge, Markdown is drawn as the
// chat draws it, and either can be edited and saved. The arrow keys (and a swipe) step through the folder's own.
import { AppWindow, Check, ChevronLeft, ChevronRight, Columns2, Pencil, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { fileUrl, q, send } from "./api";
import { useDrive } from "./DriveView";
import { GUEST } from "./guest";

export interface ViewItem {
  path: string;
  name: string;
  kind: "image" | "video" | "pdf" | "text";
}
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
  const [text, setText] = useState<string | null>(null),
    [bad, setBad] = useState(false);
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
  useEffect(() => {
    setEditing(false);
    if (item?.kind !== "text") return setText(null);
    let live = true;
    setText(null);
    setBad(false);
    fetch(fileUrl(drive, item.path))
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error())))
      .then(
        (x) => {
          if (live) setText(x.slice(0, 2_000_000));
        },
        () => {
          if (live) {
            setBad(true);
            setText("");
          }
        },
      );
    return () => {
      live = false;
    };
  }, [item?.path, item?.kind, drive]); // eslint-disable-line react-hooks/exhaustive-deps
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
    <>
      <h3 title={item.name}>{item.name}</h3>
      {items.length > 1 && <span className="muted small">{t("viewer.of", { at: at + 1, count: items.length })}</span>}
      {items.length > 1 && (
        <button
          type="button"
          className="icon-btn"
          title={t("viewer.prevTip")}
          disabled={at === 0 || editing}
          onClick={() => step(-1)}
        >
          <ChevronLeft />
        </button>
      )}
      {items.length > 1 && (
        <button
          type="button"
          className="icon-btn"
          title={t("viewer.nextTip")}
          disabled={at === items.length - 1 || editing}
          onClick={() => step(1)}
        >
          <ChevronRight />
        </button>
      )}
      {item.kind === "text" && !GUEST && !editing && text !== null && !bad && (
        <button
          type="button"
          className="icon-btn"
          title={t("viewer.editTip")}
          onClick={() => {
            setDraft(text);
            setEditing(true);
          }}
        >
          <Pencil />
        </button>
      )}
      {editing && (
        <>
          <button type="button" className="btn primary small" onClick={save}>
            <Check />
            {t("viewer.save")}
          </button>
          <button type="button" className="btn small" onClick={() => setEditing(false)}>
            {t("common:actions.cancel")}
          </button>
        </>
      )}
      <button
        type="button"
        className="icon-btn"
        title={beside ? t("viewer.windowTip") : t("viewer.besideTip")}
        onClick={onBeside}
      >
        {beside ? <AppWindow /> : <Columns2 />}
      </button>
      <button type="button" className="icon-btn" title={t("viewer.closeTip")} onClick={onClose}>
        <X />
      </button>
    </>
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
        <div className="dv-read md">
          <Markdown
            remarkPlugins={[remarkGfm]}
            components={{
              a: ({ node: _n, ...p }) => <a {...p} target="_blank" rel="noreferrer" />,
              // (A picture in it is a link, never fetched by itself: the file may be someone else's, uploaded to a shared
              // folder, and its pictures would tell them that and where it was opened.)
              img: ({ src, alt }) =>
                /^https?:\/\//i.test(String(src || "")) ? (
                  <a href={String(src)} target="_blank" rel="noreferrer">
                    {alt || String(src)}
                  </a>
                ) : (
                  <>{alt}</>
                ),
            }}
          >
            {text}
          </Markdown>
        </div>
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
