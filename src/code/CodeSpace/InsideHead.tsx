// The top and foot of the side bar when it's a project's own and stands in the left bar's place: the way back out, the
// project's name and the tabs (the main ones with the chosen one's name and the rest in a menu, or all as icons); and
// at the foot the terminal and Settings, which the left bar has otherwise.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Check, Ellipsis, LoaderCircle, PanelLeftClose, Settings, Terminal } from "lucide-react";
import { ownWindow } from "../../App/TopBar/host";
import { ProjectIcon } from "../../projects/ProjectIcon";
import { ProjectName, ProjectRow } from "../../projects/Switch";
import { useAway } from "../../projects/useAway";
import type { InsideSpace } from "./common";
import type { Core } from "./core";
import { tabsMenu } from "./hiddenTabs";

/** The tabs that always show; the others are in the menu behind "…". */
const MAIN = ["chats", "files", "search", "git"];

/** Back to the left bar, with a dot when a chat elsewhere needs the person. */
export function BackOut({ inside }: { inside: InsideSpace }) {
  const { t } = useTranslation("code");
  const { calling, goOut } = inside;
  return (
    <button
      type="button"
      className="icon-btn ins-back"
      title={calling ? t("inside.backCalling", { chat: calling }) : t("inside.back")}
      onClick={goOut}
    >
      <ArrowLeft />
      {calling && <i />}
    </button>
  );
}

export function InsideHead({ c, inside }: { c: Core; inside: InsideSpace }) {
  const { t } = useTranslation("code");
  const { sideTabs, sideTab, showSide, withKey, badges, changes, office, busy, setRailed } = c;
  const [more, setMore] = useState(false),
    moreEl = useAway(more, () => setMore(false));
  const named = inside.tabs === "named";
  const main = named ? sideTabs.filter((x) => MAIN.includes(x.id)) : sideTabs,
    rest = named ? sideTabs.filter((x) => !MAIN.includes(x.id)) : [],
    chosen = rest.find((x) => x.id === sideTab);
  const count = (id: string) =>
    id === "git" ? changes : id === "office" ? office?.badge || 0 : id === "chats" ? inside.waiting : badges[id] || 0;
  const tab = (x: (typeof sideTabs)[number]) => {
    const on = sideTab === x.id,
      n = count(x.id);
    return (
      <button
        type="button"
        key={x.id}
        role="tab"
        aria-selected={on}
        aria-label={t(x.name)}
        className={`ins-tab${on ? " on" : ""}`}
        title={withKey(t(x.name), x.command)}
        onClick={() => showSide(x.id)}
        onContextMenu={(e) => tabsMenu(e, c, x.id)}
      >
        <x.icon />
        {on && named && <span>{t(x.name)}</span>}
        {n > 0 && <b>{n > 99 ? "99+" : n}</b>}
      </button>
    );
  };
  return (
    <div className="ins-head">
      <div className="ins-top">
        <BackOut inside={inside} />
        {(inside.look.icon || inside.look.color) && <ProjectIcon p={inside.look} open className="ins-icon" />}
        <ProjectName id={inside.id} name={inside.name} folder={inside.folder} />
        {busy && (
          <span className="cs-working" title={t("codeSpace.workingTip")}>
            <LoaderCircle className="spin" />
          </span>
        )}
        <button type="button" className="icon-btn" title={t("codeSpace.collapseTip")} onClick={() => setRailed(true)}>
          <PanelLeftClose />
        </button>
      </div>
      <ProjectRow id={inside.id} />
      <div
        className={`ins-tabs${named ? (chosen ? " five" : "") : " all"}`}
        role="tablist"
        aria-label={t("codeSpace.sideAria")}
        onContextMenu={(e) => tabsMenu(e, c)}
      >
        {main.map(tab)}
        {chosen && tab(chosen)}
        {rest.length > 0 && (
          <div className="menu-wrap" ref={moreEl}>
            <button
              type="button"
              className={`ins-tab${more ? " open" : ""}`}
              aria-haspopup="menu"
              aria-expanded={more}
              title={t("inside.more")}
              onClick={() => setMore((m) => !m)}
            >
              <Ellipsis />
            </button>
            {more && (
              <div className="menu down right ins-menu" role="menu">
                {rest.map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    role="menuitem"
                    className="menu-item"
                    onClick={() => {
                      setMore(false);
                      showSide(x.id);
                    }}
                  >
                    <x.icon />
                    <span className="grow">{t(x.name)}</span>
                    {count(x.id) > 0 && <small>{count(x.id)}</small>}
                    {sideTab === x.id && <Check />}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function InsideFoot({ inside }: { inside: InsideSpace }) {
  const { t } = useTranslation("common");
  // (They're in the window's own top bar.)
  if (ownWindow) return null;
  return (
    <>
      <button
        type="button"
        className={`icon-btn${inside.termOpen ? " on" : ""}`}
        title={t("sidebar.terminalTip")}
        onClick={inside.onTerm}
      >
        <Terminal />
      </button>
      <button type="button" className="icon-btn" title={t("sidebar.settings")} onClick={inside.onSettings}>
        <Settings />
      </button>
    </>
  );
}
