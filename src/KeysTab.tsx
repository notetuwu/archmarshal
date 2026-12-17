// Settings → Keyboard shortcuts: every command (commands.ts) with its keys, found by name or by key; a click on the
// keys records new ones (two keys one after the other make a two-step shortcut, like Ctrl+K Ctrl+S). Saved as they're
// changed, on the server, like every setting.
import { askConfirm } from "./Ask";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pencil, Plus, Search, TriangleAlert, Undo2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatList } from "./i18n/format";
import {
  COMMANDS,
  comboOf,
  isChanged,
  keysOf,
  label,
  resetAllKeys,
  setKeys,
  setRecording,
  usedBy,
  useKeysVersion,
  type When,
} from "./commands";

const WHERE: Record<When, string> = {
  global: "keys.where.global",
  code: "keys.where.code",
  editor: "keys.where.editor",
};

export function KeysTab() {
  const { t } = useTranslation("settings");
  useKeysVersion();
  const [query, setQuery] = useState("");
  /** The command whose keys are being recorded: in place of them (`add`: besides them). */
  const [rec, setRec] = useState<{ id: string; add: boolean } | null>(null);
  const [steps, setSteps] = useState<string[]>([]);
  const done = useRef(0);
  const q = query.trim().toLowerCase();
  const rows = useMemo(
    () =>
      COMMANDS.filter(
        (c) =>
          !q ||
          `${c.category} ${c.title} ${keysOf(c.id).map(label).join(" ")} ${keysOf(c.id).join(" ")}`
            .toLowerCase()
            .includes(q),
      ),
    [q, rec],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = COMMANDS.some((c) => isChanged(c.id));

  // Recording: the keys pressed are the shortcut (nothing else on the page gets them). Enter keeps what was pressed;
  // a moment without a key after the first keeps it too, unless a second follows; Escape gives up.
  useEffect(() => {
    if (!rec) return;
    setRecording(true);
    let got: string[] = [];
    const keep = () => {
      if (got.length)
        setKeys(
          rec.id,
          rec.add ? [...keysOf(rec.id).filter((k) => k !== got.join(" ")), got.join(" ")] : [got.join(" ")],
        );
      setRec(null);
      setSteps([]);
    };
    const key = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        setRec(null);
        setSteps([]);
        return;
      }
      if (e.key === "Enter" && !e.ctrlKey && !e.altKey && !e.shiftKey && got.length) return keep();
      const c = comboOf(e);
      if (!c) return;
      got = got.length >= 2 ? [c] : [...got, c];
      setSteps(got);
      clearTimeout(done.current);
      done.current = window.setTimeout(keep, got.length === 2 ? 600 : 1600);
    };
    addEventListener("keydown", key, true);
    return () => {
      removeEventListener("keydown", key, true);
      setRecording(false);
      clearTimeout(done.current);
    };
  }, [rec]);

  return (
    <>
      <p className="lead">{t("keys.lead")}</p>
      <div className="row keys-top">
        <label className="keys-find">
          <Search />
          <input
            value={query}
            spellCheck={false}
            placeholder={t("keys.findPlaceholder")}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {changed && (
          <button
            className="btn small"
            onClick={async () => {
              if (await askConfirm({ ask: t("keys.resetAllConfirm"), ok: t("keys.resetAll"), danger: true }))
                resetAllKeys();
            }}
          >
            <Undo2 /> {t("keys.resetAll")}
          </button>
        )}
      </div>
      <div className="box keys-list">
        <div className="keys-row keys-head">
          <span>{t("keys.head.command")}</span>
          <span>{t("keys.head.keys")}</span>
          <span>{t("keys.head.where")}</span>
          <span />
        </div>
        {rows.map((c) => {
          const keys = keysOf(c.id),
            on = rec?.id === c.id,
            own = isChanged(c.id);
          const clash = on && steps.length ? usedBy(steps.join(" "), c.id) : [];
          return (
            <div key={c.id} className={`keys-row${on ? " on" : ""}`}>
              <span className="keys-name">
                <span className="muted">{c.category}:</span> {c.title}
                {own && <i className="keys-own">{t("keys.changed")}</i>}
              </span>
              <span className="keys-keys">
                {on ? (
                  <span className="keys-rec">
                    {steps.length ? (
                      <kbd>{label(steps.join(" "))}</kbd>
                    ) : (
                      <span className="muted">{t("keys.press")}</span>
                    )}
                    <span className="muted small">{steps.length ? t("keys.pressedHint") : t("keys.pressHint")}</span>
                    {clash.length > 0 && (
                      <span className="keys-clash">
                        <TriangleAlert /> {t("keys.clash", { commands: formatList(clash.map((x) => x.title)) })}
                      </span>
                    )}
                  </span>
                ) : (
                  <button
                    className="keys-btn"
                    title={t("keys.changeTip")}
                    onClick={() => {
                      setSteps([]);
                      setRec({ id: c.id, add: false });
                    }}
                  >
                    {keys.length ? (
                      keys.map((k) => <kbd key={k}>{label(k)}</kbd>)
                    ) : (
                      <span className="muted">{t("keys.none")}</span>
                    )}
                  </button>
                )}
              </span>
              <span className="muted small">{t(WHERE[c.when])}</span>
              <span className="keys-acts">
                {!on && (
                  <button
                    className="icon-btn"
                    title={t("keys.changeTip")}
                    onClick={() => {
                      setSteps([]);
                      setRec({ id: c.id, add: false });
                    }}
                  >
                    <Pencil />
                  </button>
                )}
                {!on && (
                  <button
                    className="icon-btn"
                    title={t("keys.addTip")}
                    onClick={() => {
                      setSteps([]);
                      setRec({ id: c.id, add: true });
                    }}
                  >
                    <Plus />
                  </button>
                )}
                {!on && keys.length > 0 && (
                  <button className="icon-btn" title={t("keys.removeTip")} onClick={() => setKeys(c.id, [])}>
                    <X />
                  </button>
                )}
                {!on && own && (
                  <button className="icon-btn" title={t("keys.resetTip")} onClick={() => setKeys(c.id, null)}>
                    <Undo2 />
                  </button>
                )}
                {on && (
                  <button
                    className="icon-btn"
                    title={t("common:actions.cancelEscTip")}
                    onClick={() => {
                      setRec(null);
                      setSteps([]);
                    }}
                  >
                    <X />
                  </button>
                )}
              </span>
            </div>
          );
        })}
        {!rows.length && <div className="empty">{t("keys.empty")}</div>}
      </div>
    </>
  );
}
