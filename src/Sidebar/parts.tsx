// Small things the left bar's parts share: which apps have a page, a value kept in the browser, the open/closed chevron.
import { ChevronDown, ChevronRight } from "lucide-react";
import type { AppInfo } from "../../shared/types";

/** An app with a page to show: an added one that has one, or Mail (part of the portal) once a Gmail account is connected. */
export const hasPage = (a: AppInfo) =>
  a.enabled && (!!a.frameUrl || (a.id === "mail" && a.builtIn && a.running) || (a.id === "drive" && a.builtIn));

export const stored = <T,>(key: string, or: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? or;
  } catch {
    return or;
  }
};

export const Chev = ({ open }: { open: boolean }) =>
  open ? <ChevronDown className="chev" /> : <ChevronRight className="chev" />;
