// Settings → Apps, one app of the list: its state and buttons in one line, and opened, what it may use, how it's
// started and the tools it gives the chat.
import { Trans, useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight, Play, RotateCw, Shapes, Trash2 } from "lucide-react";
import type { AppEntry, AppInfo } from "../../../../shared/types";
import { askConfirm } from "../../../Ask";
import { pickIcon } from "../../../IconPick";
import { AppIcon } from "../../../icons";
import { aiOn } from "../../../side";
import { StartFold } from "./StartFold";
import { LOCAL_ADDRESS, PROBLEMS, WANTS } from "./words";

interface Props {
  a: AppInfo;
  /** Its entry in the settings (none for one built in). */
  entry: AppEntry | undefined;
  entries: AppEntry[];
  brand: string;
  isOpen: boolean;
  onFold: () => void;
  /** The app being started or restarted (its address). */
  restarting: string;
  start: (a: AppInfo) => void;
  restart: (a: AppInfo) => void;
  change: (url: string, patch: Partial<AppEntry>) => void;
  save: (next: AppEntry[], done?: string) => void;
}

export function AppCard({ a, entry, entries, brand, isOpen, onFold, restarting, start, restart, change, save }: Props) {
  const { t } = useTranslation("settings");
  const shown = aiOn() ? a.tools.filter((t) => !t.hidden) : [];
  const granted = entry ? (a.wants || []).filter((w) => entry.grants[w]).length : 0;
  return (
    <div className={`box app-card${isOpen ? " open" : ""}`}>
      <div className="box-head">
        <button className="app-fold" title={isOpen ? t("apps.hideDetails") : t("apps.showDetails")} onClick={onFold}>
          {isOpen ? <ChevronDown /> : <ChevronRight />}
          <AppIcon name={a.icon} /> <b>{a.name}</b>
        </button>
        <span className={`state ${a.running ? "up" : a.enabled ? "down" : ""}`}>
          {a.running
            ? a.version
              ? t("ollama.runningVersion", { version: a.version })
              : t("strata.state.running")
            : PROBLEMS[a.problem]
              ? t(PROBLEMS[a.problem])
              : a.problem}
        </span>
        <span className="fill" />
        <button className="icon-btn" title={t("common:contextMenu.appIcon")} onClick={() => pickIcon(a)}>
          <Shapes />
        </button>
        {a.builtIn ? (
          <span className="chip">{t("apps.builtIn")}</span>
        ) : (
          <>
            {!a.running && a.enabled && entry?.start && (
              <button
                className="icon-btn"
                disabled={!!restarting}
                title={t("apps.startTip", { name: a.name })}
                onClick={() => start(a)}
              >
                {restarting === a.url ? <RotateCw className="spin" /> : <Play />}
              </button>
            )}
            {a.restart && a.running && (
              <button
                className="icon-btn"
                disabled={!!restarting}
                title={t("apps.restartTip", { name: a.name })}
                onClick={() => restart(a)}
              >
                <RotateCw className={restarting === a.url ? "spin" : ""} />
              </button>
            )}
            <label
              className="check muted"
              title={a.enabled ? t("onTip", { name: a.name }) : t("offTip", { name: a.name })}
            >
              <input
                type="checkbox"
                checked={a.enabled}
                onChange={(e) => change(a.url, { enabled: e.target.checked })}
              />{" "}
              {t("on")}
            </label>
            <button
              className="icon-btn"
              title={t("removeNameTip", { name: a.name })}
              onClick={async () => {
                if (
                  await askConfirm({
                    ask: t("apps.removeConfirm", { name: a.name }),
                    ok: t("common:actions.remove"),
                    danger: true,
                  })
                )
                  save(entries.filter((e) => e.url !== a.url));
              }}
            >
              <Trash2 />
            </button>
          </>
        )}
      </div>
      {!isOpen && (
        <span className="muted small app-line">
          {[
            a.description,
            shown.length ? t("apps.tools", { count: shown.length }) : "",
            (a.wants || []).length ? t("apps.granted", { granted, count: (a.wants || []).length }) : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      )}
      {isOpen && (
        <>
          {a.description && <span>{a.description}</span>}
          {!a.builtIn && (
            <span className="muted" style={{ fontSize: ".86em" }}>
              <Trans
                t={t}
                i18nKey={a.frameUrl ? "apps.runsAtPage" : "apps.runsAtTools"}
                values={{ url: a.url }}
                components={{ code: <code /> }}
              />
            </span>
          )}
          {entry && (a.wants || []).length > 0 && (
            <div className="grants">
              {(a.wants || []).map((w) => (
                <label className="check" key={w}>
                  <input
                    type="checkbox"
                    checked={entry.grants[w]}
                    onChange={(e) => change(a.url, { grants: { ...entry.grants, [w]: e.target.checked } })}
                  />
                  <span>
                    {t(WANTS[w].label)} <span className="muted">{t(WANTS[w].what)}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
          {entry && !a.builtIn && LOCAL_ADDRESS.test(a.url) && (
            <StartFold
              key={entry.start ? "set" : a.launch?.command || "none"}
              brand={brand}
              app={a}
              entry={entry}
              onSave={(s) => {
                const { start: _was, ...rest } = entry;
                save(
                  entries.map((e) => (e.url === a.url ? (s ? { ...rest, start: s } : rest) : e)),
                  s ? t("common:actions.saved") : "",
                );
              }}
            />
          )}
          {shown.length > 0 && (
            <details className="fold">
              <summary>{t("apps.toolsForChat", { count: shown.length })}</summary>
              <ul className="tool-list">
                {shown.map((t) => (
                  <li key={t.name}>
                    <code>{t.name}</code>
                    <span>{t.description}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}
