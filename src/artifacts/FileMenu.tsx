// The project's files in the panel's head, to go from one to another: the kit's menu, as the model is picked.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, FileText } from "lucide-react";
import { linesOf } from "../CodeBlock";
import type { ProjectFile } from "./host";

/** The project's files, to go from one to another: the kit's menu, as the model is picked. */
export function FileMenu({
  files,
  value,
  onChange,
}: {
  files: ProjectFile[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as globalThis.Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    // (A click into the preview doesn't reach this page: the menu closes when the page loses the keyboard to it.)
    const left = () => setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    window.addEventListener("blur", left);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
      window.removeEventListener("blur", left);
    };
  }, [open]);
  const { t } = useTranslation("chat");
  const picked = files.find((f) => f.id === value);
  return (
    <div className="menu-wrap art-files" ref={wrap}>
      <button
        type="button"
        className={`cp-tool model-btn${open ? " open" : ""}`}
        onClick={() => setOpen((o) => !o)}
        title={t("art.filesTip")}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <FileText />
        <span>{picked?.name}</span>
        <ChevronDown />
      </button>
      {open && (
        <div className="menu down" role="listbox">
          <div className="menu-list">
            <div className="menu-head">
              <span>{t("art.files")}</span>
              <small>{files.length}</small>
            </div>
            {files.map((f) => (
              <button
                type="button"
                key={f.id}
                role="option"
                aria-selected={f.id === value}
                className={`menu-item${f.id === value ? " on" : ""}`}
                onClick={() => {
                  onChange(f.id);
                  setOpen(false);
                }}
              >
                <span className="grow">{f.name}</span>
                <span className="cap">{f.writing ? t("art.writing") : t("art.lines", { count: linesOf(f.text) })}</span>
                {f.id === value ? <Check className="tick" /> : <span className="tick" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
