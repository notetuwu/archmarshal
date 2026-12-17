// Reading a skill: a window with its SKILL.md drawn as the text it is, before or after it is installed. An installed
// skill's other files (references, templates, scripts) can be opened in the same window; one that isn't installed
// shows its SKILL.md and a link to its folder on GitHub.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy, ExternalLink, LoaderCircle, X } from "lucide-react";
import { useCopy } from "./CodeBlock";
import { useTranslation } from "react-i18next";
import { api } from "./api";

/** Which skill: one that is here (`id`), or one a place lists (`source` with its folder `path`, or its name in the directory `skillId`). */
export interface SkillRef {
  name: string;
  id?: string;
  source?: string;
  path?: string;
  skillId?: string;
}
interface Read {
  text: string;
  file: string;
  files: string[];
  link?: string;
}

/** The lines on top of a SKILL.md (between the two `---`) are its label, not its text: taken off for reading. */
const body = (text: string) => {
  const end = text.startsWith("---") ? text.indexOf("\n---", 3) : -1;
  return end < 0 ? text : text.slice(text.indexOf("\n", end + 1) + 1);
};

export function SkillReader({ skill, onClose }: { skill: SkillRef; onClose: () => void }) {
  const { t } = useTranslation("settings");
  const dialog = useRef<HTMLDialogElement>(null);
  const [file, setFile] = useState("SKILL.md");
  const [read, setRead] = useState<Read | null>(null);
  const [files, setFiles] = useState<string[]>(["SKILL.md"]);
  const [note, setNote] = useState("");
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  useEffect(() => {
    let on = true;
    setRead(null);
    setNote("");
    const q = new URLSearchParams(
      skill.id
        ? { id: skill.id, file }
        : {
            source: skill.source || "",
            ...(skill.path != null ? { path: skill.path } : { skillId: skill.skillId || "" }),
          },
    );
    api<Read>(`/api/skills/read?${q}`)
      .then((r) => {
        if (on) {
          setRead(r);
          setFiles(r.files);
        }
      })
      .catch((e) => {
        if (on) setNote((e as Error).message);
      });
    return () => {
      on = false;
    };
  }, [skill, file]);
  const shown = read ? (read.file === "SKILL.md" ? body(read.text) : read.text) : "";
  const [copied, copy] = useCopy(read?.text || "");
  const isText = /\.(md|markdown)$/i.test(file);

  return createPortal(
    <dialog
      ref={dialog}
      className="dialog wide reader"
      onClose={onClose}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === dialog.current) dialog.current?.close();
      }}
    >
      <div className="dialog-in">
        <div className="dialog-head">
          <h3 title={skill.name}>{skill.name}</h3>
          <button
            type="button"
            className="icon-btn"
            title={t("common:actions.closeEscTip")}
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        {files.length > 1 && (
          <label className="field skill-files">
            {t("skillReader.file")}
            <select value={file} onChange={(e) => setFile(e.target.value)}>
              {files.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
        )}
        {!read && !note && (
          <p className="muted">
            <LoaderCircle className="spin" /> {t("skillReader.loading")}
          </p>
        )}
        {note && <p className="warn">{note}</p>}
        {read &&
          (isText ? (
            <div className="reader-text skill-text md" tabIndex={0}>
              <Markdown remarkPlugins={[remarkGfm]}>{shown}</Markdown>
            </div>
          ) : (
            <pre className="reader-text" tabIndex={0}>
              {shown}
            </pre>
          ))}
        <div className="dialog-foot">
          {read?.link && (
            <a className="link-btn" href={read.link} target="_blank" rel="noreferrer">
              {t("skillReader.github")} <ExternalLink />
            </a>
          )}
          <span className="fill" />
          <button type="button" className="btn small" disabled={!read} onClick={copy}>
            {copied ? <Check /> : <Copy />} {copied ? t("common:actions.copied") : t("common:actions.copy")}
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
