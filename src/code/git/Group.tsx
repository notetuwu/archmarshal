// A group of changed files in the Source control tab (Merge changes, Staged changes, Changes), folding.
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, FileInput } from "lucide-react";
import { baseName, dirName, fileKind, kept } from "../files";
import type { GitFile } from "../git-types";
import { MANY, X_KEY, markOf, type GitPanelsProps as Props } from "./common";

/** A group of changed files that folds (Merge changes, Staged changes, Changes): its head with buttons for all of
 *  them, then a row per file with its own buttons on hover. */
export function Group({
  id,
  title,
  list,
  busy,
  tools,
  acts,
  onKey,
  onChange,
  onOpen,
}: {
  id: string;
  title: string;
  list: GitFile[];
  busy: string;
  tools: ReactNode;
  acts: (c: GitFile) => ReactNode;
  onKey: (c: GitFile, key: string) => void;
  onChange: Props["onChange"];
  onOpen?: Props["onOpen"];
}) {
  const { t } = useTranslation("codeTools");
  const [open, setOpen] = useState(() => kept.get(`code-gt-open:${id}`, true));
  const [shown, setShown] = useState(MANY);
  return (
    <div className="gt-group">
      <div className="gt-ghead">
        <button
          type="button"
          className="gt-fold"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            kept.set(`code-gt-open:${id}`, !open);
          }}
          title={open ? t("git.group.collapseTip") : t("git.group.expandTip")}
        >
          <ChevronRight className={`cs-chev${open ? " open" : ""}`} />
          <span>{title}</span>
        </button>
        <span className="gt-acts">{tools}</span>
        <b className="gt-count">{list.length}</b>
      </div>
      {open &&
        list.slice(0, shown).map((c) => {
          const { Icon, tint } = fileKind(baseName(c.path)),
            gone = c.x === "D";
          return (
            <div
              key={c.path}
              role="button"
              tabIndex={0}
              className={`cs-row gt-f git-${markOf(c.x)} gt-x-${c.x === "!" ? "c" : c.x}`}
              title={`${c.path}\n${c.from ? t("git.file.renamedFrom", { from: c.from }) : t(X_KEY[c.x])}`}
              onClick={() => onChange(c.path, markOf(c.x))}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === "Enter") onChange(c.path, markOf(c.x));
                else if ((e.key === " " || e.key === "Delete") && !busy) {
                  e.preventDefault();
                  onKey(c, e.key);
                } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  const rows = [
                      ...(e.currentTarget.closest(".gt-changes")?.querySelectorAll<HTMLElement>(".gt-f") || []),
                    ],
                    i = rows.indexOf(e.currentTarget);
                  rows[i + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
                }
              }}
            >
              <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} />
              <span className="cs-label">{baseName(c.path)}</span>
              <small>{dirName(c.path)}</small>
              <span className="gt-acts" onClick={(e) => e.stopPropagation()}>
                {onOpen && !gone && (
                  <button
                    type="button"
                    tabIndex={-1}
                    className="icon-btn"
                    title={t("git.group.openTip")}
                    onClick={() => onOpen(c.path)}
                  >
                    <FileInput />
                  </button>
                )}
                {acts(c)}
              </span>
              <b className="cs-git" title={t(X_KEY[c.x])}>
                {c.x}
              </b>
            </div>
          );
        })}
      {open && list.length > shown && (
        <button
          type="button"
          className="link-btn cs-older"
          title={t("git.group.hiddenTip")}
          onClick={() => setShown(list.length)}
        >
          {t("git.group.showMore", { count: list.length - shown })}
        </button>
      )}
    </div>
  );
}
