// Settings → Skills → Browse: the public directory of skills (skills.sh, which lists skills kept in GitHub
// repositories and counts how often each was installed through it). A search field, a few topics to start from, and
// the results with their install counts; with nothing typed, the most installed. What a skill says it is for is read
// from its repository as its row is shown (server/skills.ts).
import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink, LoaderCircle, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, post } from "./api";
import { formatNumber } from "./i18n/format";
import type { SkillRef } from "./SkillReader";

interface Listing {
  source: string;
  skillId: string;
  name: string;
  installs: number;
  installed: boolean;
  page: string;
}
/** Topics to start from: the key of the name on the button, and the word the directory is asked (it matches skill
 *  names, in English). */
const TOPICS: [string, string][] = [
  ["skillsBrowse.topics.coding", "code"],
  ["skillsBrowse.topics.review", "review"],
  ["skillsBrowse.topics.debugging", "debug"],
  ["skillsBrowse.topics.testing", "test"],
  ["skillsBrowse.topics.design", "design"],
  ["skillsBrowse.topics.writing", "write"],
  ["skillsBrowse.topics.documents", "docs"],
  ["skillsBrowse.topics.data", "data"],
  ["skillsBrowse.topics.git", "git"],
  ["skillsBrowse.topics.research", "research"],
];
const count = (n: number) => formatNumber(n, { notation: "compact", maximumFractionDigits: 1 });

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
function About({ s }: { s: Listing }) {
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

/** `onInstalled`: a skill was got (the list of the ones here is read again). */
export function SkillsBrowse({
  onInstalled,
  onRead,
}: {
  onInstalled: () => void;
  /** Open one to read. */ onRead: (s: SkillRef) => void;
}) {
  const { t } = useTranslation("settings");
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState("");
  const [list, setList] = useState<Listing[] | "loading">("loading");
  const [getting, setGetting] = useState("");
  const [note, setNote] = useState("");
  const latest = useRef(0);
  /** `topic`: asked by a topic button, whose results are put most installed first (a typed search keeps the
   *  directory's order, which is by how well a skill fits the words). */
  const look = (words: string, topic = "") => {
    const n = ++latest.current;
    setAsked(topic || words);
    setList("loading");
    setNote("");
    api<{ skills: Listing[] }>(`/api/skills/browse?q=${encodeURIComponent(words)}`)
      .then((d) => {
        if (n === latest.current) setList(topic ? [...d.skills].sort((a, b) => b.installs - a.installs) : d.skills);
      })
      .catch((e) => {
        if (n === latest.current) {
          setList([]);
          setNote((e as Error).message);
        }
      });
  };
  useEffect(() => {
    look("");
  }, []);
  const install = async (s: Listing) => {
    const key = `${s.source}/${s.skillId}`;
    setGetting(key);
    setNote("");
    try {
      await post("/api/skills/install", { source: s.source, skillId: s.skillId });
      setList((l) => (Array.isArray(l) ? l.map((x) => (x === s ? { ...x, installed: true } : x)) : l));
      onInstalled();
    } catch (e) {
      setNote((e as Error).message);
    }
    setGetting("");
  };

  return (
    <>
      <div className="box">
        <form
          className="search-box"
          onSubmit={(e) => {
            e.preventDefault();
            look(q.trim());
          }}
        >
          <Search />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("skillsBrowse.placeholder")}
            aria-label={t("skillsBrowse.placeholder")}
          />
        </form>
        <div className="row">
          {TOPICS.map(([name, word]) => (
            <button
              key={name}
              className={`btn small${asked === name ? " on" : ""}`}
              onClick={() => {
                setQ("");
                look(word, name);
              }}
            >
              {t(name)}
            </button>
          ))}
        </div>
        <span className="sub">
          {!asked
            ? t("skillsBrowse.top")
            : TOPICS.some(([name]) => name === asked)
              ? t("skillsBrowse.topic", { topic: t(asked) })
              : t("skillsBrowse.for", { words: asked })}
        </span>
        <div className="rows">
          {list === "loading" && (
            <div className="src">
              <span className="muted">
                <LoaderCircle className="spin" /> {t("searching")}
              </span>
            </div>
          )}
          {Array.isArray(list) &&
            list.map((s) => {
              const key = `${s.source}/${s.skillId}`;
              return (
                <div className="src" key={key}>
                  <b>
                    <button
                      className="skill-name"
                      title={t("skills.readTip", { name: s.name })}
                      onClick={() => onRead({ name: s.name, source: s.source, skillId: s.skillId })}
                    >
                      {s.name}
                    </button>{" "}
                    <span className="chip" title={t("skillsBrowse.installsTip")}>
                      {t("skillsBrowse.installs", { count: s.installs, n: count(s.installs) })}
                    </span>
                  </b>
                  {s.installed ? (
                    <span className="state up">{t("installed")}</span>
                  ) : (
                    <button className="btn small" disabled={!!getting} onClick={() => install(s)}>
                      {getting === key ? (
                        <>
                          <LoaderCircle className="spin" /> {t("installing")}
                        </>
                      ) : (
                        <>
                          <Download /> {t("common:actions.install")}
                        </>
                      )}
                    </button>
                  )}
                  <About s={s} />
                  <small>
                    <a
                      className="link-btn"
                      href={s.page}
                      target="_blank"
                      rel="noreferrer"
                      title={t("skillsBrowse.pageTip")}
                    >
                      {s.source} <ExternalLink />
                    </a>
                  </small>
                </div>
              );
            })}
          {Array.isArray(list) && !list.length && !note && (
            <div className="src">
              <span className="muted">{t("skillsBrowse.empty")}</span>
            </div>
          )}
        </div>
        {note && <span className="warn">{note}</span>}
        <span className="muted small">{t("skillsBrowse.source")}</span>
      </div>
    </>
  );
}
