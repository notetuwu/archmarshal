// Settings → Code editor → Snippets → Built in: the snippets that come with the editor (ext/snippets-builtin.ts), a
// set for each language or group of languages. Each set opens to show its snippets as they read (prefix, name, what
// they put in); a set, or one snippet of it, can be switched off, and is then no longer offered as you type. What's
// off is kept on the server (server/code/snippets.ts) and saved as it's changed.
import { useEffect, useState } from "react";
import { Check, ChevronDown, ChevronRight, LoaderCircle, TriangleAlert } from "lucide-react";
import i18n from "i18next";
import { Trans, useTranslation } from "react-i18next";
import { SETS, describe, setName, sizeOf, type SnippetDef } from "../ext/snippets-builtin";
import { formatList } from "../../i18n/format";
import { preview } from "../ext/snippets-parse";
import { currentExtra, loadExtra, onExtra, saveOff, type Extra } from "../ext/snippets-store";

const friendly = (e: unknown) => {
  const m = (e as Error).message || String(e);
  return /failed to fetch|networkerror|load failed/i.test(m) ? i18n.t("codeTools:ask.noServer") : m;
};
/** A set's snippets, once each (one with two prefixes is one row). */
const rowsOf = (list: SnippetDef[]) => list.filter((d) => !d.prefixes || d.prefixes[0] === d.prefix);

export function BuiltInSnippets() {
  const { t } = useTranslation("codeTools");
  const [off, setOff] = useState<Extra["off"] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [note, setNote] = useState<{ text: string; warn?: boolean } | null>(null);
  const load = () => {
    setError("");
    loadExtra().then(
      (x) => setOff(x.off),
      (e) => setError(friendly(e)),
    );
  };
  useEffect(() => {
    load();
    return onExtra(() => setOff(currentExtra().off));
  }, []);

  const change = (next: Extra["off"]) => {
    setOff(next);
    saveOff(next).then(
      () => {
        const saved = t("common:actions.saved");
        setNote({ text: saved });
        setTimeout(() => setNote((n) => (n?.text === saved ? null : n)), 2500);
      },
      (e) => {
        setNote({ text: t("snippetSettings.saveError", { error: friendly(e) }), warn: true });
        setOff(currentExtra().off);
      },
    );
  };
  const flip = (list: string[], id: string, on: boolean) => (on ? list.filter((x) => x !== id) : [...list, id]);
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  if (error)
    return (
      <span className="msg-error">
        <TriangleAlert /> {t("builtIn.loadError", { error })}{" "}
        <button className="link-btn" onClick={load}>
          {t("common:actions.tryAgain")}
        </button>
      </span>
    );
  if (!off)
    return (
      <p className="muted">
        <LoaderCircle className="spin" /> {t("builtIn.loading")}
      </p>
    );
  const q = query.trim().toLowerCase();
  const hits = (d: SnippetDef) => !q || `${d.prefixes?.join(" ") ?? d.prefix} ${describe(d)}`.toLowerCase().includes(q);
  const sets = SETS.map((s) => ({ s, rows: rowsOf(s.list).filter(hits) })).filter((x) => !q || x.rows.length);
  return (
    <>
      <p className="muted">
        <Trans t={t} i18nKey="builtIn.lead" components={{ code: <code /> }} />
      </p>
      <div className="snip-head">
        <input
          type="search"
          placeholder={t("builtIn.searchPlaceholder")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={t("builtIn.searchPlaceholder")}
        />
        <span className="fill" />
        {note && (
          <span className={`set-note${note.warn ? " warn" : ""}`}>
            {note.warn ? <TriangleAlert /> : <Check />} {note.text}
          </span>
        )}
      </div>
      {!sets.length && (
        <div className="box">
          <p className="empty">{t("builtIn.noMatch", { query: query.trim() })}</p>
        </div>
      )}
      {sets.map(({ s, rows }) => {
        const on = !off.sets.includes(s.id),
          shown = !!q || open.has(s.id);
        const offHere = rowsOf(s.list).filter((d) => off.ones.includes(d.id!)).length;
        return (
          <div className={`box links snip-set${on ? "" : " off"}`} key={s.id}>
            <div className="snip-set-head">
              <button
                type="button"
                className="snip-set-open"
                aria-expanded={shown}
                title={shown ? t("git.group.collapseTip") : t("git.group.expandTip")}
                onClick={() => toggle(s.id)}
                disabled={!!q}
              >
                {shown ? <ChevronDown /> : <ChevronRight />}
                <span className="snip-what">
                  <span>{setName(s)}</span>
                  <small>
                    {offHere
                      ? t("builtIn.setInfoOff", { count: sizeOf(s), off: offHere, langs: formatList(s.langs, "unit") })
                      : t("builtIn.setInfo", { count: sizeOf(s), langs: formatList(s.langs, "unit") })}
                  </small>
                </span>
              </button>
              <label className="check" title={t("builtIn.setOnTip")}>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) => change({ ...off, sets: flip(off.sets, s.id, e.target.checked) })}
                />{" "}
                {t("builtIn.on")}
              </label>
            </div>
            {shown && (
              <div className="snip-list">
                {rows.map((d) => {
                  const one = !off.ones.includes(d.id!);
                  return (
                    <div className={`snip-row bi${one && on ? "" : " off"}`} key={d.id}>
                      <span className="snip-prefix" title={d.prefixes?.join(", ")}>
                        {d.prefixes && d.prefixes.length > 1 ? (
                          <>
                            {d.prefixes[0]} <small>{d.prefixes.slice(1).join(", ")}</small>
                          </>
                        ) : (
                          d.prefix
                        )}
                      </span>
                      <span className="snip-what">
                        <span>{describe(d)}</span>
                        <pre className="snip-body">{preview(d.body).replace(/\t/g, "  ")}</pre>
                      </span>
                      <input
                        type="checkbox"
                        checked={one}
                        disabled={!on}
                        aria-label={t("builtIn.offerAria", { prefix: d.prefix })}
                        title={!on ? t("builtIn.setOffTip") : t("builtIn.oneOnTip")}
                        onChange={(e) => change({ ...off, ones: flip(off.ones, d.id!, e.target.checked) })}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
