// Settings → Code editor → Snippets → Find more: snippet packs from Open VSX (open-vsx.org, the open registry of VS
// Code extensions), made by others. The packs installed (a switch each, and Remove), a search of Open VSX's Snippets
// category, and a look inside a pack before it's installed (its languages, how many snippets, some of them). The
// server downloads the extension and keeps only its snippet files (server/code/snippets.ts); their snippets are then
// offered as you type in files of their languages, labelled with the pack's name.
import { useEffect, useRef, useState } from "react";
import { Check, Download, ExternalLink, LoaderCircle, Search, Star, Trash2, TriangleAlert, Undo2 } from "lucide-react";
import i18n from "i18next";
import { Trans, useTranslation } from "react-i18next";
import { api } from "../../api";
import { formatList, formatNumber } from "../../i18n/format";
import {
  currentExtra,
  installPack,
  loadExtra,
  onExtra,
  removePack,
  switchPack,
  type PackInfo,
} from "../ext/snippets-store";

interface Found {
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
interface Look {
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

const friendly = (e: unknown) => {
  const m = (e as Error).message || String(e);
  return /failed to fetch|networkerror|load failed/i.test(m) ? i18n.t("codeTools:ask.noServer") : m;
};
/** A pack's languages, each once. */
const langsOf = (files: { languages: string[] }[]) => {
  const l = [...new Set(files.flatMap((f) => f.languages))];
  return l.length ? formatList(l, "unit") : i18n.t("codeTools:snippetSettings.allLanguages");
};
/** The link to Open VSX in the lead, with its outside-link mark (the words come from the sentence). */
const OpenVsx = ({ children }: { children?: React.ReactNode }) => (
  <a href="https://open-vsx.org" target="_blank" rel="noreferrer">
    {children} <ExternalLink />
  </a>
);
const IDEAS = ["react", "vue", "python", "tailwind", "rust", "go", "svelte", "angular"];

export function SnippetPacks() {
  const { t } = useTranslation("codeTools");
  const [packs, setPacks] = useState<PackInfo[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState("");
  const [found, setFound] = useState<{ total: number; results: Found[] } | null>(null);
  const [busy, setBusy] = useState<"search" | "more" | null>(null);
  const [findError, setFindError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [looks, setLooks] = useState<Record<string, Look | "loading" | { error: string }>>({});
  const [working, setWorking] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; warn?: boolean; undo?: string } | null>(null);
  const seq = useRef(0);

  const load = () => {
    setError("");
    loadExtra().then(
      (x) => setPacks(x.packs),
      (e) => setError(friendly(e)),
    );
  };
  useEffect(() => {
    load();
    return onExtra(() => setPacks(currentExtra().packs));
  }, []);
  const say = (text: string, warn = false, undo?: string) => {
    setNote({ text, warn, undo });
    if (!warn) setTimeout(() => setNote((n) => (n?.text === text ? null : n)), undo ? 8000 : 3000);
  };

  const find = (query: string, more = false) => {
    const n = ++seq.current;
    setBusy(more ? "more" : "search");
    setFindError("");
    if (!more) {
      setAsked(query);
      setOpen(null);
    }
    const offset = more && found ? found.results.length : 0;
    api<{ total: number; results: Found[] }>(
      `/api/code/x/snippets/registry?${new URLSearchParams({ q: query, offset: String(offset) })}`,
    )
      .then(
        (r) => {
          if (n === seq.current)
            setFound(
              more && found
                ? {
                    total: r.total,
                    results: [...found.results, ...r.results.filter((x) => !found.results.some((y) => y.id === x.id))],
                  }
                : r,
            );
        },
        (e) => {
          if (n === seq.current) {
            setFindError(friendly(e));
            if (!more) setFound(null);
          }
        },
      )
      .finally(() => {
        if (n === seq.current) setBusy(null);
      });
  };
  const look = (id: string) => {
    if (open === id) {
      setOpen(null);
      return;
    }
    setOpen(id);
    const had = looks[id];
    if (had && had !== "loading" && !("error" in had)) return;
    setLooks((x) => ({ ...x, [id]: "loading" }));
    api<Look>(`/api/code/x/snippets/registry/look?${new URLSearchParams({ id })}`).then(
      (l) => setLooks((x) => ({ ...x, [id]: l })),
      (e) => setLooks((x) => ({ ...x, [id]: { error: friendly(e) } })),
    );
  };
  const act = async (id: string, work: () => Promise<unknown>, done: string, undo?: string) => {
    setWorking(id);
    try {
      await work();
      say(done, false, undo);
    } catch (e) {
      say(friendly(e), true);
    } finally {
      setWorking(null);
    }
  };
  /** "Saved", what failed, or what was removed with Undo (it's installed again: the server still has it at hand). */
  const noteEl = note && (
    <span className={`set-note${note.warn ? " warn" : ""}`}>
      {note.warn ? <TriangleAlert /> : <Check />} {note.text}
      {note.undo && (
        <button
          className="link-btn"
          onClick={() => {
            const id = note.undo!;
            setNote(null);
            void act(id, () => installPack(id), t("packs.reinstalledToast"));
          }}
        >
          <Undo2 /> {t("common:actions.undo")}
        </button>
      )}
    </span>
  );
  const installed = new Set((packs || []).map((p) => p.id));

  return (
    <>
      <p className="muted">
        <Trans t={t} i18nKey="packs.lead" components={{ link: <OpenVsx /> }} />
      </p>

      {error && (
        <span className="msg-error">
          <TriangleAlert /> {t("packs.loadError", { error })}{" "}
          <button className="link-btn" onClick={load}>
            {t("common:actions.tryAgain")}
          </button>
        </span>
      )}
      {!packs && !error && (
        <p className="muted">
          <LoaderCircle className="spin" /> {t("packs.loading")}
        </p>
      )}
      {packs && packs.length > 0 && (
        <>
          <div className="snip-head snip-sub">
            <h3>{t("packs.installed")}</h3>
            <span className="fill" />
            {noteEl}
          </div>
          <div className="box links">
            <div className="rows">
              {packs.map((p) => {
                const n = p.files.reduce((a, f) => a + f.count, 0);
                return (
                  <div className={`snip-pack${p.on ? "" : " off"}`} key={p.id}>
                    <span className="snip-what">
                      <span>
                        <b>{p.title}</b>{" "}
                        <small>{t("packs.byVersion", { publisher: p.publisher, version: p.version })}</small>
                      </span>
                      <small>{t("packs.snippetsFor", { count: n, langs: langsOf(p.files) })}</small>
                    </span>
                    <span className="snip-acts">
                      <label className="check" title={t("packs.onTip")}>
                        <input
                          type="checkbox"
                          checked={p.on}
                          disabled={working === p.id}
                          onChange={(e) =>
                            void act(
                              p.id,
                              () => switchPack(p.id, e.target.checked),
                              e.target.checked
                                ? t("packs.onToast", { title: p.title })
                                : t("packs.offToast", { title: p.title }),
                            )
                          }
                        />{" "}
                        {t("builtIn.on")}
                      </label>
                      <button
                        className="icon-btn"
                        title={t("packs.removeTip")}
                        disabled={working === p.id}
                        onClick={() =>
                          void act(p.id, () => removePack(p.id), t("packs.removedToast", { title: p.title }), p.id)
                        }
                      >
                        <Trash2 />
                      </button>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      <div className="snip-head snip-sub">
        <h3>{t("packs.find")}</h3>
        <span className="fill" />
        {!packs?.length && noteEl}
      </div>
      <form
        className="search-box"
        onSubmit={(e) => {
          e.preventDefault();
          find(q.trim());
        }}
      >
        <Search />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("packs.searchPlaceholder")}
          aria-label={t("packs.searchAria")}
        />
      </form>
      {busy === "search" && (
        <p className="muted">
          <LoaderCircle className="spin" /> {t("packs.searching")}
        </p>
      )}
      {findError && (
        <p className="msg-error">
          <TriangleAlert /> {findError}{" "}
          <button className="link-btn" onClick={() => find(asked)}>
            {t("common:actions.tryAgain")}
          </button>
        </p>
      )}
      {!found && !busy && !findError && (
        <p className="muted snip-ideas">
          {t("packs.ideas")}{" "}
          {IDEAS.map((w, i) => (
            <span key={w}>
              {i ? ", " : ""}
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setQ(w);
                  find(w);
                }}
              >
                {w}
              </button>
            </span>
          ))}
        </p>
      )}
      {found &&
        busy !== "search" &&
        (found.results.length ? (
          <div className="box links">
            <div className="rows">
              {found.results.map((r) => {
                const l = looks[r.id],
                  isOpen = open === r.id,
                  have = installed.has(r.id);
                return (
                  <div className="snip-found" key={r.id}>
                    <button
                      type="button"
                      className={`snip-pack find${isOpen ? " on" : ""}`}
                      aria-expanded={isOpen}
                      title={isOpen ? undefined : t("packs.lookTip")}
                      onClick={() => look(r.id)}
                    >
                      <span className="snip-what">
                        <span>
                          <b>{r.title}</b> <small>{t("packs.by", { publisher: r.publisher })}</small>
                        </span>
                        {r.description && <small className="snip-desc">{r.description}</small>}
                        <small>
                          {t("packs.downloads", {
                            count: r.downloads,
                            n: formatNumber(r.downloads, { notation: "compact" }),
                          })}
                          {r.rating != null ? (
                            <>
                              {" "}
                              · <Star className="snip-star" />{" "}
                              {t("packs.rating", {
                                rating: formatNumber(r.rating, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
                                count: r.reviews,
                              })}
                            </>
                          ) : null}
                          {r.deprecated ? ` · ${t("packs.deprecated")}` : ""}
                        </small>
                      </span>
                      {have ? (
                        <span className="state up">{t("packs.installedState")}</span>
                      ) : (
                        <span className="link-btn">{isOpen ? t("packs.hide") : t("packs.look")}</span>
                      )}
                    </button>
                    {isOpen && (
                      <div className="snip-look">
                        {l === "loading" && (
                          <p className="muted">
                            <LoaderCircle className="spin" /> {t("packs.downloading")}
                          </p>
                        )}
                        {l && l !== "loading" && "error" in l && (
                          <p className="msg-error">
                            <TriangleAlert /> {l.error}{" "}
                            <button
                              className="link-btn"
                              onClick={() => {
                                setLooks(({ [r.id]: _gone, ...rest }) => rest);
                                setOpen(null);
                                setTimeout(() => look(r.id));
                              }}
                            >
                              {t("common:actions.tryAgain")}
                            </button>
                          </p>
                        )}
                        {l && l !== "loading" && !("error" in l) && (
                          <>
                            {l.total ? (
                              <p>
                                {l.files.length > 1
                                  ? t("packs.snippetsInFiles", {
                                      count: l.total,
                                      langs: langsOf(l.files),
                                      files: l.files.length,
                                    })
                                  : t("packs.snippetsFor", { count: l.total, langs: langsOf(l.files) })}
                              </p>
                            ) : (
                              <p className="warn">{t("packs.noSnippets")}</p>
                            )}
                            {l.sample.length > 0 && (
                              <div className="snip-sample">
                                {l.sample.map((s, i) => (
                                  <span key={i} title={s.languages.join(", ")}>
                                    <code>{s.prefix}</code> {s.name}
                                  </span>
                                ))}
                                {l.total > l.sample.length && (
                                  <span className="muted">
                                    {t("packs.andMore", { count: l.total - l.sample.length })}
                                  </span>
                                )}
                              </div>
                            )}
                            <div className="snip-look-foot">
                              <small className="muted">
                                {[
                                  l.version && t("packs.version", { version: l.version }),
                                  l.license && t("packs.license", { license: l.license }),
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </small>
                              {l.homepage && /^https:\/\//.test(l.homepage) && (
                                <a className="link-btn" href={l.homepage} target="_blank" rel="noreferrer">
                                  {t("packs.homepage")} <ExternalLink />
                                </a>
                              )}
                              <span className="fill" />
                              {installed.has(l.id) ? (
                                <span className="state up">{t("packs.installedState")}</span>
                              ) : (
                                <button
                                  className="btn small primary"
                                  disabled={!l.total || working === l.id}
                                  title={t("packs.installTip")}
                                  onClick={() =>
                                    void act(
                                      l.id,
                                      () => installPack(l.id),
                                      t("packs.installedToast", { title: l.title }),
                                    )
                                  }
                                >
                                  {working === l.id ? <LoaderCircle className="spin" /> : <Download />}{" "}
                                  {working === l.id ? t("packs.installing") : t("common:actions.install")}
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              {found.results.length < found.total && (
                <div className="snip-more">
                  <button className="btn small" disabled={!!busy} onClick={() => find(asked, true)}>
                    {busy === "more" ? (
                      <>
                        <LoaderCircle className="spin" /> {t("history.loadingShort")}
                      </>
                    ) : (
                      t("git.group.showMore", { count: found.total - found.results.length })
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="box">
            <p className="empty">{t("packs.noResults", { query: asked })}</p>
          </div>
        ))}
    </>
  );
}
