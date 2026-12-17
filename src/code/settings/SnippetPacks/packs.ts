// What Open VSX answers about snippet packs (a search's results, a look inside one), and small helpers to show them.
import i18n from "i18next";
import { formatList } from "../../../i18n/format";

export interface Found {
  id: string;
  title: string;
  publisher: string;
  description: string;
  version: string;
  downloads: number;
  rating: number | null;
  reviews: number;
  verified: boolean;
  deprecated: boolean;
  installed: boolean;
}
export interface Look {
  id: string;
  title: string;
  publisher: string;
  description: string;
  version: string;
  downloads: number;
  rating: number | null;
  reviews: number;
  license: string;
  homepage: string;
  files: { languages: string[]; count: number }[];
  total: number;
  sample: { prefix: string; name: string; languages: string[] }[];
  installed: boolean;
}

export const friendly = (e: unknown) => {
  const m = (e as Error).message || String(e);
  return /failed to fetch|networkerror|load failed/i.test(m) ? i18n.t("codeTools:ask.noServer") : m;
};
/** A pack's languages, each once. */
export const langsOf = (files: { languages: string[] }[]) => {
  const l = [...new Set(files.flatMap((f) => f.languages))];
  return l.length ? formatList(l, "unit") : i18n.t("codeTools:snippetSettings.allLanguages");
};
export const IDEAS = ["react", "vue", "python", "tailwind", "rust", "go", "svelte", "angular"];
