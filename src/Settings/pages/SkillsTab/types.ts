// Settings → Skills, the shapes of what the server answers (server/skills/) and a skill's size as it's said.
import { formatNumber } from "../../../i18n/format";

export interface Skill {
  id: string;
  name: string;
  description: string;
  license: string;
  enabled: boolean;
  source: string;
  byChat?: boolean;
  files: number;
  bytes: number;
  scripts: boolean;
}
export interface View {
  skills: Skill[];
  sources: string[];
  defaultSource: string;
}
export interface Offered {
  source: string;
  path: string;
  id: string;
  name: string;
  description: string;
  license: string;
  files: number;
  bytes: number;
  scripts: boolean;
  installed: boolean;
}

export const size = (bytes: number) =>
  bytes >= 1e6
    ? formatNumber(bytes / 1e6, { style: "unit", unit: "megabyte", maximumFractionDigits: 1, minimumFractionDigits: 1 })
    : formatNumber(Math.max(1, Math.round(bytes / 1000)), { style: "unit", unit: "kilobyte" });
