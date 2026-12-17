// A menu to pick a model with, by where each comes from (as the message box has it, ModelMenu.tsx): the model that
// suggests as you type (AiSettings.tsx), and the model of other features (GitSettings.tsx, voice/Talk.tsx).
import { useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import type { ModelInfo, ModelList } from "../../../shared/types";
import { useTranslation } from "react-i18next";
import { useModelMenu } from "./useModelMenu";
import "../css/inlineai.css";

/** The model that suggests: a menu of every model by where it comes from, as the message box has (ModelMenu.tsx).
 *  Picking one here never starts it. Also the model of other features (`aria` is the menu's accessible name, a whole sentence of the caller's, `none` the first
 *  entry, for "" when the feature has a default of its own: GitSettings.tsx). */
export function ModelPick({
  models,
  failed,
  value,
  onChange,
  aria,
  about,
  none,
}: {
  models: ModelList | null;
  failed: string;
  value: string;
  onChange: (id: string) => void;
  /** The menu's name, with the model shown (none: nothing picked). */ aria?: (model?: string) => string;
  about?: string;
  none?: string;
}) {
  const { t } = useTranslation("codeTools");
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState("");
  const wrap = useRef<HTMLDivElement>(null);
  const all = models?.models || [];
  const picked = all.find((m) => m.id === value);
  const up = useModelMenu(open, setOpen, wrap);

  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = all.filter((m) => words.every((w) => `${m.name} ${m.provider}`.toLowerCase().includes(w)));
  const groups = [...new Set(shown.map((m) => m.providerId))];
  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
    setFind("");
    wrap.current?.querySelector("button")?.focus();
  };
  /** The arrows go through the entries, from the find field too. */
  const arrows = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [...(wrap.current?.querySelectorAll<HTMLElement>(".menu-item") || [])];
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + items.length) % items.length].focus();
  };
  const hint = (m: ModelInfo) => (m.starts ? t("ai.pick.notRunning") : "");
  const shownName = picked?.name || (value ? value.slice(value.indexOf("::") + 2) : none || "");
  return (
    <div className="menu-wrap ai-model-wrap" ref={wrap} onKeyDown={arrows}>
      <button
        type="button"
        className={`btn ai-model${open ? " open" : ""}`}
        onClick={() => setOpen((o) => !o)}
        title={about ?? t("ai.pick.tip")}
        aria-label={
          aria
            ? aria(shownName || undefined)
            : shownName
              ? t("ai.pick.aria", { model: shownName })
              : t("ai.pick.ariaNone")
        }
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span>{shownName || t("ai.pick.placeholder")}</span>
        <ChevronDown />
      </button>
      {open && (
        <div className={`menu ${up ? "up" : "down"}`} role="listbox">
          {all.length > 8 && (
            <input
              className="menu-find"
              autoFocus
              placeholder={t("ai.pick.find")}
              aria-label={t("ai.pick.find")}
              value={find}
              onChange={(e) => setFind(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && shown[0]) {
                  e.preventDefault();
                  choose(shown[0].id);
                }
              }}
            />
          )}
          <div className="menu-list">
            {none && !words.length && (
              <button
                type="button"
                role="option"
                aria-selected={!value}
                className={`menu-item${!value ? " on" : ""}`}
                onClick={() => choose("")}
              >
                <span className="grow">{none}</span>
                {!value ? <Check className="tick" /> : <span className="tick" />}
              </button>
            )}
            {groups.map((g) => {
              const list = shown.filter((m) => m.providerId === g);
              return (
                <div key={g}>
                  <div className="menu-head">
                    <span>{list[0].provider}</span>
                    <small>
                      {list[0].local
                        ? t("ai.pick.local")
                        : list[0].place === "network"
                          ? t("ai.pick.network")
                          : t("ai.pick.online")}
                    </small>
                  </div>
                  {list.map((m) => (
                    <button
                      type="button"
                      key={m.id}
                      role="option"
                      aria-selected={m.id === value}
                      className={`menu-item${m.id === value ? " on" : ""}`}
                      onClick={() => choose(m.id)}
                    >
                      <span className="grow">
                        {m.name}
                        {hint(m) && <small className="menu-hint"> {hint(m)}</small>}
                      </span>
                      {m.running && <span className="state up menu-state">{t("ai.pick.running")}</span>}
                      {m.id === value ? <Check className="tick" /> : <span className="tick" />}
                    </button>
                  ))}
                </div>
              );
            })}
            {!shown.length && (
              <div className="menu-empty">
                {!models
                  ? failed
                    ? t("ask.modelsError", { error: failed })
                    : t("ai.pick.loading")
                  : all.length
                    ? t("ai.pick.noMatch")
                    : t("ai.pick.empty")}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
