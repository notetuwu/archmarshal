// Settings → Skills: instructions for particular kinds of task, in the open "Agent Skills" form (a folder with a
// SKILL.md). The ones here with a switch each, and the ones a GitHub repository offers, to install with a click
// (server/skills/). The chat reads a skill when a request fits it (Agent mode).
import { useCallback, useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, post } from "../../../api";
import { SkillReader, type SkillRef } from "../../../SkillReader";
import { SkillsBrowse } from "../SkillsBrowse";
import { HaveTab } from "./HaveTab";
import { RepoTab } from "./RepoTab";
import type { Offered, View } from "./types";

export function SkillsTab({ onChanged }: { brand: string; onChanged: () => void }) {
  const { t } = useTranslation("settings");
  const [view, setView] = useState<View | null>(null);
  const [tab, setTab] = useState<"have" | "browse" | "get">("have");
  const [source, setSource] = useState("");
  const [offered, setOffered] = useState<Offered[] | "loading" | null>(null);
  /** The skill being got (its path in the repository). */
  const [getting, setGetting] = useState("");
  const [adding, setAdding] = useState("");
  const [note, setNote] = useState("");
  /** The skill open to read (null: none). */
  const [reading, setReading] = useState<SkillRef | null>(null);
  const took = useCallback(
    (v: View) => {
      setView(v);
      onChanged();
    },
    [onChanged],
  );

  useEffect(() => {
    api<View>("/api/skills")
      .then((v) => {
        setView(v);
        setSource(v.defaultSource);
        if (!v.skills.length) setTab("browse");
      })
      .catch((e) => setNote((e as Error).message));
  }, []);
  const look = useCallback((from: string, fresh = false) => {
    setOffered("loading");
    setNote("");
    api<{ skills: Offered[] }>(`/api/skills/catalog?source=${encodeURIComponent(from)}${fresh ? "&fresh=1" : ""}`)
      .then((d) => setOffered(d.skills))
      .catch((e) => {
        setOffered(null);
        setNote((e as Error).message);
      });
  }, []);
  useEffect(() => {
    if (tab === "get" && source) look(source);
  }, [tab, source, look]);

  if (!view) return <p className="muted">{note || t("skills.loading")}</p>;
  const act = async (work: () => Promise<View>) => {
    setNote("");
    try {
      took(await work());
      return true;
    } catch (e) {
      setNote((e as Error).message);
      return false;
    }
  };
  const install = async (s: Offered) => {
    setGetting(s.path || s.id);
    if (await act(() => post<View>("/api/skills/install", { source: s.source, path: s.path })))
      setOffered((list) =>
        Array.isArray(list) ? list.map((x) => (x.path === s.path ? { ...x, installed: true } : x)) : list,
      );
    setGetting("");
  };
  const addSource = async () => {
    const typed = adding.trim();
    if (!typed) return;
    setNote(t("skills.checking", { source: typed }));
    try {
      const v = await post<View>("/api/skills/sources", { add: typed });
      took(v);
      setAdding("");
      setNote("");
      // (The one just added is the last in the list.)
      setSource(v.sources[v.sources.length - 1]);
    } catch (e) {
      setNote((e as Error).message);
    }
  };

  return (
    <>
      <p className="lead">{t("skills.lead")}</p>
      <div className="tabs">
        <button className={tab === "have" ? "on" : ""} onClick={() => setTab("have")}>
          {t("skills.tabs.have")} <b className="tab-n">{view.skills.length}</b>
        </button>
        <button className={tab === "browse" ? "on" : ""} onClick={() => setTab("browse")}>
          {t("skills.tabs.browse")}
        </button>
        <button className={tab === "get" ? "on" : ""} onClick={() => setTab("get")}>
          {t("skills.tabs.repo")}
        </button>
      </div>

      {tab === "have" && <HaveTab view={view} act={act} setReading={setReading} onBrowse={() => setTab("browse")} />}

      {reading && <SkillReader skill={reading} onClose={() => setReading(null)} />}
      {tab === "browse" && (
        <SkillsBrowse
          onRead={setReading}
          onInstalled={() =>
            api<View>("/api/skills")
              .then(took)
              .catch(() => {})
          }
        />
      )}

      {tab === "get" && (
        <RepoTab
          view={view}
          source={source}
          setSource={setSource}
          offered={offered}
          look={look}
          act={act}
          getting={getting}
          install={install}
          setReading={setReading}
          adding={adding}
          setAdding={setAdding}
          addSource={addSource}
        />
      )}
      {note && (
        <p className="warn" style={{ marginTop: 12 }}>
          <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {note}
        </p>
      )}
    </>
  );
}
