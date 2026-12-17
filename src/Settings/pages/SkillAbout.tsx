// Settings → Skills → Browse, what a skill of the directory says it is for: read from its repository as its row is
// shown (server/skills/), a few at a time, and kept while the page is open.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api";

/** A skill of the directory, as /api/skills/browse lists it. */
export interface Listing {
  source: string;
  skillId: string;
  name: string;
  installs: number;
  installed: boolean;
  page: string;
}

// Descriptions are asked for a few at a time (each makes the server look into a repository), and kept while the page is open.
const known = new Map<string, string>();
let running = 0;
const waiting: (() => void)[] = [];
function describe(s: Listing): Promise<string> {
  const key = `${s.source}/${s.skillId}`;
  if (known.has(key)) return Promise.resolve(known.get(key)!);
  return new Promise((resolve) => {
    const go = () => {
      running++;
      api<{ description: string }>(
        `/api/skills/describe?source=${encodeURIComponent(s.source)}&id=${encodeURIComponent(s.skillId)}`,
      )
        .then(
          (d) => d.description,
          () => "",
        )
        .then((text) => {
          known.set(key, text);
          resolve(text);
        })
        .finally(() => {
          running--;
          waiting.shift()?.();
        });
    };
    if (running < 4) go();
    else waiting.push(go);
  });
}
export function About({ s }: { s: Listing }) {
  const { t } = useTranslation("settings");
  const [text, setText] = useState<string | null>(known.get(`${s.source}/${s.skillId}`) ?? null);
  useEffect(() => {
    let on = true;
    describe(s).then((t) => {
      if (on) setText(t);
    });
    return () => {
      on = false;
    };
  }, [s]);
  return (
    <small title={text || ""}>{text === null ? t("skillsBrowse.describing") : text || t("skills.noDescription")}</small>
  );
}
