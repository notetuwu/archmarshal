// The phone's projects page: the projects, and one project's chats.
import { useContext, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft } from "lucide-react";
import { ProjectIcon } from "../projects/ProjectIcon";
import { Projects } from "../projects/runs";
import { RunMark, shortAgo } from "../projects/parts";

/** The projects, and one project's chats. */
export function ProjectsPage({ onChat }: { onChat: (id: string) => void }) {
  const { t } = useTranslation("common");
  const { projects, runs } = useContext(Projects);
  const [at, setAt] = useState("");
  useEffect(() => {
    const go = (e: Event) => setAt(String((e as CustomEvent).detail || ""));
    window.addEventListener("phone:project", go);
    return () => window.removeEventListener("phone:project", go);
  }, []);
  const p = projects.find((x) => x.id === at);
  if (p)
    return (
      <div className="ph-page">
        <button type="button" className="ph-back" onClick={() => setAt("")}>
          <ChevronLeft /> {t("sidebar.projects")}
        </button>
        <h1>{p.name}</h1>
        <small className="ph-sub">{p.folder}</small>
        <div className="ph-head">{t("sidebar.chats")}</div>
        {p.chats
          .filter((c) => !c.startedBy)
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .map((c) => (
            <button type="button" key={c.id} className="ph-item" onClick={() => onChat(c.id)}>
              <span className="ph-item-main">
                <b>
                  {runs[c.id] && runs[c.id].state !== "idle" && <RunMark run={runs[c.id]} />}
                  {c.title}
                </b>
                {c.last?.text && <small>{c.last.text}</small>}
              </span>
              <small className="ph-when">{shortAgo(c.updatedAt)}</small>
            </button>
          ))}
        {!p.chats.length && <span className="ph-none">{t("sidebar.noChats")}</span>}
      </div>
    );
  return (
    <div className="ph-page">
      <h1>{t("sidebar.projects")}</h1>
      {[...projects]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((x) => (
          <button type="button" key={x.id} className="ph-item" onClick={() => setAt(x.id)}>
            <ProjectIcon p={x} className="ph-item-icon" />
            <span className="ph-item-main">
              <b>{x.name}</b>
              <small>{t("sidebar.chatCount", { count: x.chats.length })}</small>
            </span>
            <small className="ph-when">{shortAgo(x.updatedAt)}</small>
          </button>
        ))}
      {!projects.length && <span className="ph-none">{t("phone.noProjects")}</span>}
    </div>
  );
}
