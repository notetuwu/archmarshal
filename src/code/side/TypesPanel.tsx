// The side bar's Types tab: a type from an object. An object is pasted into the box (or taken from what's selected in
// the open file), the language is picked from a menu, and the type shows under it as it's typed, to copy or to put
// in at the cursor. The reading and the writing are types-convert/; this is only the tab. The language and the
// options are remembered (kept, files.ts). Something else can hand it text: a window event "cs:types" with {text}.
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { TriangleAlert, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { baseName, kept } from "../files";
import { KEY, OPTIONS, remembered, type Kept } from "./types-kept";
import { LangMenu } from "./TypesLangMenu";
import { TypesOutput } from "./TypesOutput";
import type { SideProps } from "./types";
import { convert, LANGS, type Result } from "./types-convert";

/** Text handed over before the tab was ever shown (it's only made once it's looked at): taken when it is. */
let waiting: string | null = null;
if (typeof window !== "undefined")
  window.addEventListener("cs:types", (e) => {
    const t = (e as CustomEvent<{ text?: unknown }>).detail?.text;
    if (typeof t === "string") waiting = t;
  });

/** (The code view calls a tab as a function, so the tab itself has to be a component of its own to keep its state.) */
export function TypesPanel(props: SideProps) {
  return <Types {...props} />;
}

function Types({ active, editors, say }: SideProps) {
  const { t } = useTranslation("codeTools");
  const [text, setText] = useState(() => {
    const got = waiting || "";
    waiting = null;
    return got;
  });
  const [name, setName] = useState("");
  const [opts, setOpts] = useState(remembered);
  const box = useRef<HTMLTextAreaElement>(null);
  const change = (patch: Partial<Kept>) =>
    setOpts((o) => {
      const next = { ...o, ...patch };
      kept.set(KEY, next);
      return next;
    });

  useEffect(() => {
    const take = (e: Event) => {
      const got = (e as CustomEvent<{ text?: unknown }>).detail?.text;
      waiting = null;
      if (typeof got === "string") {
        setText(got);
        box.current?.focus();
      }
    };
    window.addEventListener("cs:types", take);
    return () => window.removeEventListener("cs:types", take);
  }, []);

  const lang = LANGS.find((l) => l.id === opts.lang) || LANGS[0];
  // (A big paste is read a moment after the keys, so typing in the box never waits for it.)
  const read = useDeferredValue(text);
  const result = useMemo(() => convert(read, { ...opts, name }), [read, name, opts]);
  // While a mistake is being typed over, the type as it last read stays under the note (dimmed), so the bar doesn't
  // jump with every key.
  const last = useRef<Extract<Result, { ok: true }> | null>(null);
  if (result.ok) last.current = result;
  else if (result.empty) last.current = null;
  const out = result.ok ? result : result.empty ? null : last.current;
  const code = out ? out.code : "";
  const file = active ? baseName(active) : "";

  const useSelection = () => {
    const sel = active && editors ? editors.selection(active) : "";
    if (sel.trim()) setText(sel);
    else say(active ? t("types.noSelection", { file }) : t("types.noFile"));
  };
  const insert = () => {
    if (!active || !editors || !code) return;
    // (The type appearing in the file says it worked; only when it couldn't be put in is there something to say.)
    const before = editors.docText(active);
    editors.replaceSelection(active, code);
    if (editors.docText(active) === before)
      say(before == null ? t("types.notText", { file }) : t("types.readOnly", { file }));
  };
  /** Puts the cursor in the box where the reading stopped. */
  const showPlace = () => {
    if (result.ok || !box.current) return;
    box.current.focus();
    box.current.setSelectionRange(Math.min(text.length, result.pos), Math.min(text.length, result.pos + 1));
  };

  return (
    <div className="ty">
      <LangMenu value={opts.lang} onChange={(id) => change({ lang: id })} />
      <label className="field ty-name">
        <span>{t("types.name")}</span>
        <input
          value={name}
          spellCheck={false}
          placeholder={out?.suggested || "Root"}
          onChange={(e) => setName(e.target.value)}
          title={t("types.nameTip")}
        />
      </label>
      <div className="ty-in">
        <textarea
          ref={box}
          value={text}
          spellCheck={false}
          wrap="off"
          aria-label={t("types.inputAria")}
          aria-invalid={!result.ok && !result.empty}
          placeholder={'{ id: 1, name: "Ada", tags: ["a"] }'}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="ty-in-foot">
          <button
            type="button"
            className="btn small"
            onClick={useSelection}
            disabled={!active || !editors}
            title={active ? t("types.useSelectionTip", { file }) : t("types.noFileTip")}
          >
            {t("types.useSelection")}
          </button>
          {text && (
            <button
              type="button"
              className="icon-btn"
              title={t("common:actions.clear")}
              onClick={() => {
                setText("");
                box.current?.focus();
              }}
            >
              <X />
            </button>
          )}
        </div>
      </div>
      {lang.uses.length > 0 && (
        <div className="ty-opts">
          {OPTIONS.filter((o) => lang.uses.includes(o.key)).map((o) => {
            const on = o.key === "missing" ? opts.missing === "nullable" : opts[o.key];
            return (
              <label className="check" key={o.key} title={t(o.title)}>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) =>
                    change(
                      o.key === "missing"
                        ? { missing: e.target.checked ? "nullable" : "optional" }
                        : { [o.key]: e.target.checked },
                    )
                  }
                />
                <span>{t(o.label)}</span>
              </label>
            );
          })}
        </div>
      )}
      {!result.ok && !result.empty && (
        <div className="cs-note warn ty-error" role="alert">
          <TriangleAlert />
          <span>
            {t("types.errorAt", { line: result.line, col: result.col, message: result.message })}{" "}
            <button type="button" className="link-btn" onClick={showPlace}>
              {t("types.showWhere")}
            </button>
          </span>
        </div>
      )}
      {out ? (
        <TypesOutput
          out={out}
          stale={!result.ok}
          langName={lang.name}
          canInsert={!!active && !!editors}
          insertTip={active ? t("types.insertTip", { file }) : t("types.noFileTip")}
          insert={insert}
        />
      ) : (
        !result.ok && result.empty && <div className="ty-empty">{t("types.empty")}</div>
      )}
    </div>
  );
}
