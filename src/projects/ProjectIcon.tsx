// A project's icon wherever it's listed: the one the person picked for it (IconPick.tsx), else a folder (open while the
// project is the one shown), in its colour when it has one.
import { Folder, FolderOpen } from "lucide-react";
import type { ProjectSummary } from "../../shared/projects";
import { AppIcon } from "../icons";

type Look = Pick<ProjectSummary, "icon" | "color">;

export function ProjectIcon({ p, open, className = "" }: { p: Look; open?: boolean; className?: string }) {
  const style = p.color ? { color: p.color } : undefined;
  if (p.icon) return <AppIcon name={p.icon} className={className} style={style} />;
  const Icon = open ? FolderOpen : Folder;
  return <Icon className={`${className}${p.color ? " pj-tint" : ""}`} style={style} />;
}
