// Settings → Code editor → Snippets → Find more: snippet packs from Open VSX (open-vsx.org, the open registry of VS
// Code extensions), made by others. The packs installed (a switch each, and Remove), a search of Open VSX's Snippets
// category, and a look inside a pack before it's installed (its languages, how many snippets, some of them). The
// server downloads the extension and keeps only its snippet files (server/code/snippets/); their snippets are then
// offered as you type in files of their languages, labelled with the pack's name.
import { Check, ExternalLink, LoaderCircle, Search, TriangleAlert, Undo2 } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { installPack } from "../../ext/snippets/store";
import { IDEAS } from "./packs";
import { useSnippetPacks } from "./useSnippetPacks";
import { InstalledPacks } from "./InstalledPacks";
import { FoundPacks } from "./FoundPacks";

/** The link to Open VSX in the lead, with its outside-link mark (the words come from the sentence). */
const OpenVsx = ({ children }: { children?: React.ReactNode }) => (
  <a href="https://open-vsx.org" target="_blank" rel="noreferrer">
    {children} <ExternalLink />
  </a>
);

export function SnippetPacks() {
  const { t } = useTranslation("codeTools");
  const s = useSnippetPacks();
  const { packs, error, q, setQ, asked, found, busy, findError, note, setNote, load, find, act } = s;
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
      {packs && packs.length > 0 && <InstalledPacks s={s} noteEl={noteEl} />}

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
      {found && busy !== "search" && <FoundPacks s={s} installed={installed} />}
    </>
  );
}
