// Settings → Code editor → Snippets → Find more: snippet packs from Open VSX (open-vsx.org, the open registry of VS
// Code extensions), made by others. The packs installed (a switch each, and Remove), a search of Open VSX's Snippets
// category, and a look inside a pack before it's installed (its languages, how many snippets, some of them). The
// server downloads the extension and keeps only its snippet files (server/code/snippets.ts); their snippets are then
// offered as you type in files of their languages, labelled with the pack's name.
import { useEffect, useRef, useState } from "react";
import { Check, Download, ExternalLink, LoaderCircle, Search, Star, Trash2, TriangleAlert, Undo2 } from "lucide-react";
import { api } from "../../api";
import { currentExtra, installPack, loadExtra, onExtra, removePack, switchPack, type PackInfo } from "../ext/snippets-store";

interface Found { id: string; title: string; publisher: string; description: string; version: string; downloads: number; rating: number | null; reviews: number; verified: boolean; deprecated: boolean; installed: boolean }
interface Look {
  id: string; title: string; publisher: string; description: string; version: string; downloads: number; rating: number | null; reviews: number; license: string; homepage: string;
  files: { languages: string[]; count: number }[]; total: number; sample: { prefix: string; name: string; languages: string[] }[]; installed: boolean;
}

const friendly = (e: unknown) => { const m = (e as Error).message || String(e); return /failed to fetch|networkerror|load failed/i.test(m) ? "The server isn't answering. It may be starting again." : m; };
const count = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** A pack's languages, each once. */
const langsOf = (files: { languages: string[] }[]) => { const l = [...new Set(files.flatMap((f) => f.languages))]; return l.length ? l.join(", ") : "every language"; };
const IDEAS = ["react", "vue", "python", "tailwind", "rust", "go", "svelte", "angular"];

export function SnippetPacks() {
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

  const load = () => { setError(""); loadExtra().then((x) => setPacks(x.packs), (e) => setError(friendly(e))); };
  useEffect(() => { load(); return onExtra(() => setPacks(currentExtra().packs)); }, []);
  const say = (text: string, warn = false, undo?: string) => { setNote({ text, warn, undo }); if (!warn) setTimeout(() => setNote((n) => (n?.text === text ? null : n)), undo ? 8000 : 3000); };

  const find = (query: string, more = false) => {
    const n = ++seq.current;
    setBusy(more ? "more" : "search"); setFindError("");
    if (!more) { setAsked(query); setOpen(null); }
    const offset = more && found ? found.results.length : 0;
    api<{ total: number; results: Found[] }>(`/api/code/x/snippets/registry?${new URLSearchParams({ q: query, offset: String(offset) })}`)
      .then((r) => { if (n === seq.current) setFound(more && found ? { total: r.total, results: [...found.results, ...r.results.filter((x) => !found.results.some((y) => y.id === x.id))] } : r); },
        (e) => { if (n === seq.current) { setFindError(friendly(e)); if (!more) setFound(null); } })
      .finally(() => { if (n === seq.current) setBusy(null); });
  };
  const look = (id: string) => {
    if (open === id) { setOpen(null); return; }
    setOpen(id);
    const had = looks[id];
    if (had && had !== "loading" && !("error" in had)) return;
    setLooks((x) => ({ ...x, [id]: "loading" }));
    api<Look>(`/api/code/x/snippets/registry/look?${new URLSearchParams({ id })}`).then((l) => setLooks((x) => ({ ...x, [id]: l })), (e) => setLooks((x) => ({ ...x, [id]: { error: friendly(e) } })));
  };
  const act = async (id: string, work: () => Promise<unknown>, done: string, undo?: string) => {
    setWorking(id);
    try { await work(); say(done, false, undo); } catch (e) { say(friendly(e), true); } finally { setWorking(null); }
  };
  /** "Saved", what failed, or what was removed with Undo (it's installed again: the server still has it at hand). */
  const noteEl = note && <span className={`set-note${note.warn ? " warn" : ""}`}>{note.warn ? <TriangleAlert /> : <Check />} {note.text}
    {note.undo && <button className="link-btn" title="Install it again" onClick={() => { const id = note.undo!; setNote(null); void act(id, () => installPack(id), "Installed it again"); }}><Undo2 /> Undo</button>}</span>;
  const installed = new Set((packs || []).map((p) => p.id));

  return (
    <>
      <p className="muted">Snippet packs are VS Code extensions from <a href="https://open-vsx.org" target="_blank" rel="noreferrer">Open VSX <ExternalLink /></a>, the open registry of extensions, made by others. Only their snippet files are kept; nothing else of them is kept or run. Their snippets are offered in files of their languages, with the pack's name beside them.</p>

      {error && <span className="msg-error"><TriangleAlert /> The installed packs couldn't be read. {error} <button className="link-btn" onClick={load}>Try again</button></span>}
      {!packs && !error && <p className="muted"><LoaderCircle className="spin" /> Reading the installed packs…</p>}
      {packs && packs.length > 0 && <>
        <div className="snip-head snip-sub"><h3>Installed</h3><span className="fill" />{noteEl}</div>
        <div className="box links"><div className="rows">
          {packs.map((p) => {
            const n = p.files.reduce((a, f) => a + f.count, 0);
            return (
              <div className={`snip-pack${p.on ? "" : " off"}`} key={p.id}>
                <span className="snip-what">
                  <span><b>{p.title}</b> <small>by {p.publisher} · {p.version}</small></span>
                  <small>{plural(n, "snippet")} for {langsOf(p.files)}</small>
                </span>
                <span className="snip-acts">
                  <label className="check" title={p.on ? "Stop offering this pack's snippets as you type (it stays installed)" : "Offer this pack's snippets as you type again"}>
                    <input type="checkbox" checked={p.on} disabled={working === p.id} onChange={(e) => void act(p.id, () => switchPack(p.id, e.target.checked), e.target.checked ? `${p.title} is on` : `${p.title} is off`)} /> On
                  </label>
                  <button className="icon-btn" title="Remove this pack (its snippets are deleted from this computer; you can install it again)" disabled={working === p.id} onClick={() => void act(p.id, () => removePack(p.id), `Removed ${p.title}.`, p.id)}><Trash2 /></button>
                </span>
              </div>
            );
          })}
        </div></div>
      </>}

      <div className="snip-head snip-sub"><h3>Find a pack</h3><span className="fill" />{!packs?.length && noteEl}</div>
      <form className="search-box" onSubmit={(e) => { e.preventDefault(); find(q.trim()); }}>
        <Search /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Open VSX for snippets: react, vue, python, tailwind…" aria-label="Search Open VSX for snippet packs" />
      </form>
      {busy === "search" && <p className="muted"><LoaderCircle className="spin" /> Searching Open VSX…</p>}
      {findError && <p className="msg-error"><TriangleAlert /> {findError} <button className="link-btn" onClick={() => find(asked)}>Try again</button></p>}
      {!found && !busy && !findError && <p className="muted snip-ideas">Search for a language or a framework, for example {IDEAS.map((w, i) => <span key={w}>{i ? ", " : ""}<button type="button" className="link-btn" title={`Search Open VSX for ${w} snippets`} onClick={() => { setQ(w); find(w); }}>{w}</button></span>)}.</p>}
      {found && busy !== "search" && (found.results.length ? (
        <div className="box links"><div className="rows">
          {found.results.map((r) => {
            const l = looks[r.id], isOpen = open === r.id, have = installed.has(r.id);
            return (
              <div className="snip-found" key={r.id}>
                <button type="button" className={`snip-pack find${isOpen ? " on" : ""}`} aria-expanded={isOpen} title={isOpen ? "Hide what's in it" : "Look inside: its languages and snippets (it's downloaded to read them, not installed)"} onClick={() => look(r.id)}>
                  <span className="snip-what">
                    <span><b>{r.title}</b> <small>by {r.publisher}</small></span>
                    {r.description && <small className="snip-desc">{r.description}</small>}
                    <small>{count(r.downloads)} downloads{r.rating != null ? <> · <Star className="snip-star" /> {r.rating.toFixed(1)} ({plural(r.reviews, "review")})</> : null}{r.deprecated ? " · no longer kept up" : ""}</small>
                  </span>
                  {have ? <span className="state up">installed</span> : <span className="link-btn">{isOpen ? "Hide" : "Look inside"}</span>}
                </button>
                {isOpen && <div className="snip-look">
                  {l === "loading" && <p className="muted"><LoaderCircle className="spin" /> Downloading it from Open VSX to look inside…</p>}
                  {l && l !== "loading" && "error" in l && <p className="msg-error"><TriangleAlert /> {l.error} <button className="link-btn" onClick={() => { setLooks(({ [r.id]: _gone, ...rest }) => rest); setOpen(null); setTimeout(() => look(r.id)); }}>Try again</button></p>}
                  {l && l !== "loading" && !("error" in l) && <>
                    {l.total ? <p>{plural(l.total, "snippet")} for {langsOf(l.files)}{l.files.length > 1 ? ` (in ${l.files.length} files)` : ""}.</p>
                      : <p className="warn">There are no snippets in it that can be read: it's listed under Snippets, but it's something else.</p>}
                    {l.sample.length > 0 && <div className="snip-sample">
                      {l.sample.map((s, i) => <span key={i} title={s.languages.join(", ")}><code>{s.prefix}</code> {s.name}</span>)}
                      {l.total > l.sample.length && <span className="muted">and {l.total - l.sample.length} more</span>}
                    </div>}
                    <div className="snip-look-foot">
                      <small className="muted">{[l.version && `Version ${l.version}`, l.license && `${l.license} licence`].filter(Boolean).join(" · ")}</small>
                      {l.homepage && /^https:\/\//.test(l.homepage) && <a className="link-btn" href={l.homepage} target="_blank" rel="noreferrer" title="Its page, outside the app">Its page <ExternalLink /></a>}
                      <span className="fill" />
                      {installed.has(l.id) ? <span className="state up">installed</span>
                        : <button className="btn small primary" disabled={!l.total || working === l.id} title={`Keep its snippet files and offer them as you type (from ${l.publisher}, through Open VSX)`}
                          onClick={() => void act(l.id, () => installPack(l.id), `Installed ${l.title}: its snippets are offered as you type`)}>
                          {working === l.id ? <LoaderCircle className="spin" /> : <Download />} {working === l.id ? "Installing…" : "Install"}
                        </button>}
                    </div>
                  </>}
                </div>}
              </div>
            );
          })}
          {found.results.length < found.total && <div className="snip-more"><button className="btn small" disabled={!!busy} onClick={() => find(asked, true)}>{busy === "more" ? <><LoaderCircle className="spin" /> Loading…</> : `Show more (${found.total - found.results.length} left)`}</button></div>}
        </div></div>
      ) : <div className="box"><p className="empty">Open VSX has no snippet packs for "{asked}". Try another word, such as the language's name.</p></div>)}
    </>
  );
}
