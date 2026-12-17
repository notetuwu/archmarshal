// Settings → Code editor → Snippets (pieces of code with places to fill in, offered in the editor's completion list
// when their prefix is typed), in three tabs: Yours (the person's own, kept on the server in VS Code's format by
// server/code/snippets/, so a snippets file from VS Code can be brought in as it is; saved as they're changed),
// Built in (BuiltInSnippets.tsx) and Find more (packs from Open VSX: SnippetPacks.tsx).
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { currentExtra, loadExtra, onExtra } from "../../ext/snippets/store";
import { BuiltInSnippets } from "../BuiltInSnippets";
import { SnippetPacks } from "../SnippetPacks";
import { OwnSnippets } from "./OwnSnippets";
import "../../css/snippets.css";
import "../../css/snippets-builtin.css";
import "../../css/snippets-packs.css";

type Tab = "yours" | "built" | "more";
let lastTab: Tab = "yours";
export function SnippetSettings() {
  const { t } = useTranslation("codeTools");
  const [tab, setTab] = useState<Tab>(lastTab);
  const [, redraw] = useState(0);
  useEffect(() => {
    void loadExtra().catch(() => {});
    return onExtra(() => redraw((n) => n + 1));
  }, []);
  const packs = currentExtra().packs.length;
  const go = (to: Tab) => {
    lastTab = to;
    setTab(to);
  };
  return (
    <>
      <div className="tabs" role="tablist" aria-label={t("snippetSettings.tabsAria")}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "yours"}
          className={tab === "yours" ? "on" : ""}
          onClick={() => go("yours")}
        >
          {t("snippetSettings.yours")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "built"}
          className={tab === "built" ? "on" : ""}
          onClick={() => go("built")}
        >
          {t("snippetSettings.builtIn")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "more"}
          className={tab === "more" ? "on" : ""}
          title={t("snippetSettings.moreTip")}
          onClick={() => go("more")}
        >
          {t("snippetSettings.more")}
          {packs > 0 && <b className="tab-n">{packs}</b>}
        </button>
      </div>
      {tab === "yours" && <OwnSnippets />}
      {tab === "built" && <BuiltInSnippets />}
      {tab === "more" && <SnippetPacks />}
    </>
  );
}
