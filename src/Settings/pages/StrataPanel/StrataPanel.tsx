// Settings → Local models → Strata: Strata on this computer. Whether it's installed (and installing
// it, where that can be done from here), the model it serves, the models it has, getting one and running it. Strata
// serves one model at a time, so running one stops the one before. What it's doing (running, starting, downloading…)
// is the one look every view shares (useStrataNow, shared/strata.ts), so this page never says otherwise than the
// list of local models, the model menu or a chat's line.
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../../api";
import { strataLook, useStrataNow } from "../../../StrataStart";
import { FindTab } from "./FindTab";
import { HaveTab } from "./HaveTab";
import { strataState } from "./state";
import { StrataHero } from "./StrataHero";
import type { Info } from "./types";
import { useFindState } from "./useFindState";

/** `children`: the settings that belong to Strata itself (starting its last model, its address), under its status. */
export function StrataPanel({
  onChanged,
  idle,
  children,
}: {
  onChanged: () => void;
  /** The setting "keep the model loaded", in minutes (0: always), as the page has it now. */ idle?: number;
  children?: ReactNode;
}) {
  const { t } = useTranslation("settings");
  const [tab, setTab] = useState<"have" | "find">("have");
  const [info, setInfo] = useState<Info | null>(null);
  const [note, setNote] = useState("");
  const f = useFindState();
  const load = useCallback(
    () =>
      api<Info>("/api/strata")
        .then(setInfo)
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  // What it's doing, live (the look every view shares). When that changes (a model started, stopped, got), the lists
  // are read again, and the page's model list too.
  const now = useStrataNow(true);
  const turn = now ? `${now.state}|${now.model}|${now.serving.join()}` : "";
  const first = useRef(true);
  useEffect(() => {
    if (!turn) return;
    if (first.current) {
      first.current = false;
      return;
    }
    load();
    onChanged();
  }, [turn, load, onChanged]);
  const updated = useCallback(() => {
    load();
    onChanged();
    strataLook();
  }, [load, onChanged]);
  // While Strata installs: look every second.
  const installing = info?.install.phase === "running";
  useEffect(() => {
    if (!installing) return;
    const timer = setInterval(load, 1000);
    return () => {
      clearInterval(timer);
      onChanged();
    };
  }, [installing, load, onChanged]);

  if (!info) return <p className="muted">{t("strata.loading")}</p>;
  const act = async (work: () => Promise<unknown>) => {
    setNote("");
    // (A stop takes a while and says "Stopping" meanwhile: looked at at once, not only once it's done.)
    const soon = setTimeout(strataLook, 250);
    try {
      await work();
      await load();
      onChanged();
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      clearTimeout(soon);
      strataLook();
    }
  };
  const s = strataState(info, now, act, setNote);
  return (
    <>
      <StrataHero s={s} idle={idle} updated={updated} />

      {info.installed && (
        <>
          <div className="tabs">
            <button className={tab === "have" ? "on" : ""} onClick={() => setTab("have")}>
              {t("installed")} <b className="tab-n">{info.models.length}</b>
            </button>
            <button className={tab === "find" ? "on" : ""} onClick={() => setTab("find")}>
              {t("strata.findTab")}
            </button>
          </div>
          {tab === "have" && <HaveTab s={s} onFind={() => setTab("find")} />}
          {tab === "find" && <FindTab s={s} f={f} />}
        </>
      )}
      {note && <span className="warn">{note}</span>}
      {info.installed && tab === "have" && children && (
        <>
          <span className="sub">{t("strata.settingsHead")}</span>
          <div className="box strata-settings">{children}</div>
        </>
      )}
    </>
  );
}
