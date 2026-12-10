// Reading an attached text (a pasted text, a text file): a dialog with the text, Copy, and what else the caller offers.
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, X } from "lucide-react";
import { useCopy } from "./CodeBlock";

/** "120 lines, 5,300 characters". */
export function sizeOf(text: string) {
  const lines = text ? text.split("\n").length : 0, chars = text.length;
  return `${lines.toLocaleString("en")} line${lines === 1 ? "" : "s"}, ${chars.toLocaleString("en")} character${chars === 1 ? "" : "s"}`;
}

/** `actions` are buttons of the caller's, put before Copy (for example "Put it in the message"). */
export function TextReader({ title, text, actions, onClose }: { title: string; text: string; actions?: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = dialog.current; if (d && !d.open) d.showModal(); }, []);
  const [copied, copy] = useCopy(text);
  // On the body, not where it was opened from: the message box is a form, and a message bubble keeps line breaks.
  return createPortal(
    <dialog ref={dialog} className="dialog wide reader" onClose={onClose} onClick={(e) => { e.stopPropagation(); if (e.target === dialog.current) dialog.current?.close(); }}>
      <div className="dialog-in">
        <div className="dialog-head">
          <h3 title={title}>{title}</h3>
          <button type="button" className="icon-btn" title="Close (Esc)" onClick={() => dialog.current?.close()}><X /></button>
        </div>
        <span className="reader-size">{sizeOf(text)}</span>
        <pre className="reader-text" tabIndex={0}>{text}</pre>
        <div className="dialog-foot">
          <span className="fill" />
          {actions}
          <button type="button" className="btn small" onClick={copy}>{copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}</button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
