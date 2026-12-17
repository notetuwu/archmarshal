// Settings → Code editor → Suggestions as you type: whether a model suggests what comes next in the editor
// (../ext/inlineAi.ts), which model, how long it waits after the last key, and how much it may suggest. Off until
// switched on here; everything is saved as it's changed (the server keeps it, server/code/complete.ts).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, TriangleAlert } from "lucide-react";
import type { ModelInfo, ModelList } from "../../../shared/types";
import { useTranslation } from "react-i18next";
import { api } from "../../api";
import { formatNumber } from "../../i18n/format";
import { keysOf, label, useKeysVersion } from "../../commands";
import { loadSuggest, setSuggest, useSuggest, type SuggestSize } from "../ext/inlineAi-store";
import "../css/inlineai.css";

/** The waits to choose from, and their names (keys of the codeTools texts). */
const DELAYS: [ms: number, name: string][] = [
  [200, "ai.delay.instant"],
  [400, "ai.delay.short"],
  [800, "ai.delay.medium"],
  [1500, "ai.delay.long"],
];
/** How much a suggestion may be: its name and its tooltip (keys of the codeTools texts). */
const SIZES: [id: SuggestSize, name: string, about: string][] = [
  ["line", "ai.size.line", "ai.size.lineTip"],
  ["lines", "ai.size.lines", "ai.size.linesTip"],
  ["block", "ai.size.block", "ai.size.blockTip"],
];

export function AiSettings() {
  const { t } = useTranslation("codeTools");
  const { settings: s, loaded, unread } = useSuggest();
  const [models, setModels] = useState<ModelList | null>(null);
  const [failed, setFailed] = useState("");
  const [note, setNote] = useState("");
  useKeysVersion();
  useEffect(() => {
    void loadSuggest();
    api<ModelList>("/api/models").then(setModels, (e) => setFailed((e as Error).message));
  }, []);
  const change = (patch: Parameters<typeof setSuggest>[0]) => {
    setNote("");
    void setSuggest(patch).then((err) => setNote(err ? t("ai.saveError", { error: err }) : ""));
  };
  const picked = models?.models.find((m) => m.id === s.model);
  const name = s.model.slice(s.model.indexOf("::") + 2);
  const askKey = keysOf("editor.aiSuggest")[0];
  /** Switching on without a model picked takes the first one on this computer that's ready, when there is one. */
  const flip = (on: boolean) => {
    const first = on && !s.model ? models?.models.find((m) => m.local && !m.starts) : undefined;
    change(first ? { on, model: first.id } : { on });
  };
  if (!loaded && unread)
    return (
      <div className="box ai-set">
        <span className="ai-set-warn">
          <TriangleAlert />
          {t("ai.loadError", { error: unread })}
        </span>
        <div>
          <button type="button" className="btn" onClick={() => void loadSuggest()}>
            {t("common:actions.tryAgain")}
          </button>
        </div>
      </div>
    );
  if (!loaded)
    return (
      <div className="box">
        <span className="muted">{t("history.loadingShort")}</span>
      </div>
    );
  return (
    <div className="box ai-set">
      <label className="check">
        <input type="checkbox" checked={s.on} onChange={(e) => flip(e.target.checked)} /> {t("ai.on")}
      </label>
      <span className="muted small">{askKey ? t("ai.onKeyHint", { key: label(askKey) }) : t("ai.onHint")}</span>
      <label className="check">
        <input type="checkbox" checked={s.wake} onChange={(e) => change({ wake: e.target.checked })} /> {t("ai.wake")}
      </label>
      <span className="muted small">{t("ai.wakeHint")}</span>
      <div className="ai-set-rows">
        <div className="ai-set-row">
          <span>{t("ai.model")}</span>
          <ModelPick models={models} failed={failed} value={s.model} onChange={(model) => change({ model })} />
        </div>
        <div className="ai-set-row">
          <span>{t("ai.delay.label")}</span>
          <div className="seg" role="group" aria-label={t("ai.delay.label")}>
            {DELAYS.map(([ms, n]) => (
              <button
                type="button"
                key={ms}
                className={s.delay === ms ? "on" : ""}
                aria-pressed={s.delay === ms}
                title={t("ai.delay.tip", { seconds: formatNumber(ms / 1000) })}
                onClick={() => change({ delay: ms })}
              >
                {t(n)}
              </button>
            ))}
          </div>
        </div>
        <div className="ai-set-row">
          <span>{t("ai.size.label")}</span>
          <div className="seg" role="group" aria-label={t("ai.size.label")}>
            {SIZES.map(([id, n, about]) => (
              <button
                type="button"
                key={id}
                className={s.size === id ? "on" : ""}
                aria-pressed={s.size === id}
                title={t(about)}
                onClick={() => change({ size: id })}
              >
                {t(n)}
              </button>
            ))}
          </div>
        </div>
      </div>
      {note && (
        <span className="ai-set-warn">
          <TriangleAlert />
          {note}
        </span>
      )}
      {s.on && !s.model && (
        <span className="ai-set-warn">
          <TriangleAlert />
          {t("ai.pickModel")}
        </span>
      )}
      {s.model && models && !picked && (
        <span className="ai-set-warn">
          <TriangleAlert />
          {t("ai.unavailable", { model: name })}
        </span>
      )}
      {picked?.place === "online" && picked.providerId !== "claude-code" && (
        <span className="ai-set-warn">
          <TriangleAlert />
          {t("ai.online", { model: picked.name, provider: picked.provider })}
        </span>
      )}
      {picked?.place === "network" && (
        <span className="muted small">{t("ai.network", { model: picked.name, machine: picked.provider })}</span>
      )}
      {picked?.providerId === "claude-code" && (
        <span className="ai-set-warn">
          <TriangleAlert />
          {t("ai.claudeCode", { model: picked.name })}
        </span>
      )}
      {picked?.starts && (
        <span className="ai-set-warn">
          <TriangleAlert />
          {t("ai.notRunning", { model: picked.name })}
        </span>
      )}
      <span className="muted small">
        {t("ai.privacy")}
        {picked?.providerId === "ollama" ? ` ${t("ai.ollama")}` : ""}
      </span>
    </div>
  );
}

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
  const [up, setUp] = useState(false);
  const [find, setFind] = useState("");
  const wrap = useRef<HTMLDivElement>(null);
  const all = models?.models || [];
  const picked = all.find((m) => m.id === value);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    // (Escape closes the menu, not the settings window it's in.)
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        setOpen(false);
        wrap.current?.querySelector("button")?.focus();
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);
  // Whichever side has more room, and the room it has: the menu's list shrinks and scrolls inside.
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const fit = () => {
      const menu = wrap.current!.querySelector<HTMLElement>(".menu");
      if (!menu) return;
      const r = wrap.current!.getBoundingClientRect(),
        box = (wrap.current!.closest(".set-body") || document.documentElement).getBoundingClientRect();
      const above = r.top - box.top,
        below = box.bottom - r.bottom,
        upward = above > below;
      setUp(upward);
      menu.style.setProperty("--menu-room", `${Math.max((upward ? above : below) - 8, 120)}px`);
    };
    fit();
    wrap.current.querySelector<HTMLElement>(".menu-item.on")?.scrollIntoView({ block: "nearest" });
    // (The settings scrolling under the open menu changes the room too.)
    const body = wrap.current.closest(".set-body");
    window.addEventListener("resize", fit);
    body?.addEventListener("scroll", fit, { passive: true });
    return () => {
      window.removeEventListener("resize", fit);
      body?.removeEventListener("scroll", fit);
    };
  }, [open]);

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
