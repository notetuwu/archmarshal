// Settings → Local models → Ollama: Ollama on this computer. Whether it's installed and running (and installing it,
// where that can be done from here), the graphics card, the models installed, models from ollama.com that fit this
// card, a search of its library, and downloads with their progress. The trip planner's local-model manager, moved here.
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../../api";
import { FindTab } from "./FindTab";
import { FitTab } from "./FitTab";
import { HaveTab } from "./HaveTab";
import { OllamaStatus } from "./OllamaStatus";
import { ollamaState } from "./state";
import type { Info, Rec } from "./types";
import { useLibrary } from "./useLibrary";

/** `children`: the settings that belong to Ollama itself (starting by itself, its address), shown under its status. */
export function OllamaPanel({ onChanged, children }: { onChanged: () => void; children?: ReactNode }) {
  const { t } = useTranslation("settings");
  const [tab, setTab] = useState<"have" | "fit" | "find">("have");
  const [info, setInfo] = useState<Info | null>(null);
  const [recs, setRecs] = useState<Rec[] | null>(null);
  const [note, setNote] = useState("");
  const lib = useLibrary();
  const load = useCallback(
    () =>
      api<Info>("/api/ollama")
        .then(setInfo)
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    load();
    api<{ models: Rec[] }>("/api/ollama/recommend")
      .then((r) => setRecs(r.models))
      .catch(() => setRecs([]));
  }, [load]);

  const updated = useCallback(() => {
    load();
    onChanged();
  }, [load, onChanged]);
  // While something downloads or Ollama installs: look every second; when it's done, the model list is read again.
  const busy = !!info && (info.pulls.some((p) => !p.done) || info.install.phase === "running");
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(load, 1000);
    return () => {
      clearInterval(timer);
      onChanged();
    };
  }, [busy, load, onChanged]);

  if (!info) return <p className="muted">{t("ollama.loading")}</p>;
  const act = async (work: () => Promise<unknown>) => {
    setNote("");
    try {
      await work();
      await load();
      onChanged();
    } catch (e) {
      setNote((e as Error).message);
    }
  };
  const o = ollamaState(info, act);

  return (
    <>
      <OllamaStatus o={o} updated={updated}>
        {children}
      </OllamaStatus>

      {info.running && (
        <>
          <div className="tabs">
            <button className={tab === "have" ? "on" : ""} onClick={() => setTab("have")}>
              {t("installed")} <b className="tab-n">{info.models.length}</b>
            </button>
            {recs !== null && recs.length > 0 && !info.remote && (
              <button className={tab === "fit" ? "on" : ""} onClick={() => setTab("fit")}>
                {t("ollama.fitTab")}
              </button>
            )}
            <button className={tab === "find" ? "on" : ""} onClick={() => setTab("find")}>
              {t("strata.findTab")}
            </button>
          </div>
          {tab === "have" && <HaveTab o={o} onFind={() => setTab(recs?.length ? "fit" : "find")} />}

          {info.remote && <span className="muted small">{t("ollama.remotePull")}</span>}
          {tab === "fit" && recs !== null && recs.length > 0 && !info.remote && <FitTab o={o} recs={recs} />}

          {tab === "find" && <FindTab o={o} lib={lib} note={note} setNote={setNote} />}
        </>
      )}
      {note && <span className="warn">{note}</span>}
    </>
  );
}
