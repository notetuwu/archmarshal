// The top bar of the app's own window (host.ts), as VS Code has one: the menus, back and forward through
// everywhere the person was, a box in the middle that names where they are and finds anything (../../finder/), the side bar's, the panel's, the
// theme's and Settings' buttons, and the window's own three. The bar itself drags the window.
import "./top-bar.css";
import "./corner.css";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Minus,
  Palette,
  PanelBottom,
  PanelLeft,
  Search,
  Settings,
  Square,
  X,
} from "lucide-react";
import { keysOf, label, run, useKeysVersion } from "../../commands";
import { Mark } from "../../Mark";
import { useTrail } from "../../backForward";
import type { View } from "../types";
import { usePanel } from "../../term/panel";
import { askWindow, ownWindow, useHost } from "./host";
import { Menus } from "./Menus";

/** `place`: where the person is, by name, and `kind` of place ("" on a page that isn't up yet, or a phone-sized one: only the window's buttons). */
interface Props {
  place: string;
  kind?: View["kind"];
  full?: boolean;
  /** The terminal's button shows (Settings → Features). */
  terminal?: boolean;
}
export function TopBar({ place, kind = "chat", full = true, terminal = true }: Props) {
  const { t } = useTranslation("common");
  const { max, away } = useHost();
  const open = usePanel().open,
    trail = useTrail();
  useKeysVersion();
  if (!ownWindow) return null;
  const tip = (name: string, id: string) => {
    const k = keysOf(id)[0];
    return k ? `${name} (${label(k)})` : name;
  };
  const button = (id: string, name: string, Icon: typeof Search, on = false, off = false) => (
    <button
      type="button"
      className={`icon-btn${on ? " on" : ""}`}
      title={tip(name, id)}
      disabled={off}
      onClick={() => run(id)}
    >
      <Icon />
    </button>
  );
  return (
    <header
      className={`topbar${away ? " away" : ""}`}
      // (The window takes a press on the bar before the page hears of it, by its styles: this is for a WebView2 too old.)
      onPointerDown={(e) => {
        if (e.button === 0 && !(e.target as Element).closest("button, .menu, .tb-edge")) askWindow("drag");
      }}
    >
      {!max && <div className="tb-edge" onPointerDown={() => askWindow("top")} />}
      <div className="tb-left">
        <Mark />
        {full && <Menus kind={kind} app={place} />}
      </div>
      {full && (
        <div className="tb-mid">
          {button("code.back", t("topBar.back"), ArrowLeft, false, !trail.back)}
          {button("code.forward", t("topBar.forward"), ArrowRight, false, !trail.forward)}
          <button
            type="button"
            className="tb-find"
            title={tip(t("topBar.findTip"), "find")}
            onClick={() => run("find")}
          >
            <Search />
            <span>{place}</span>
          </button>
        </div>
      )}
      <div className="tb-right">
        {full && (
          <>
            {button("view.sidebar", t("topBar.sideBar"), PanelLeft)}
            {terminal && button("view.terminal", t("topBar.panel"), PanelBottom, open)}
            {button("settings.theme", t("topBar.theme"), Palette)}
            {button("settings.open", t("topBar.settings"), Settings)}
          </>
        )}
        <div className="tb-win">
          <button type="button" data-does="min" aria-label={t("topBar.min")} onClick={() => askWindow("min")}>
            <Minus />
          </button>
          <button
            type="button"
            data-does="max"
            aria-label={t(max ? "topBar.restore" : "topBar.max")}
            onClick={() => askWindow("max")}
          >
            {max ? <Copy className="tb-restore" /> : <Square />}
          </button>
          <button
            type="button"
            data-does="close"
            className="tb-close"
            aria-label={t("topBar.close")}
            onClick={() => askWindow("close")}
          >
            <X />
          </button>
        </div>
      </div>
    </header>
  );
}
