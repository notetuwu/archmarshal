// What the chat tiles of a project's page are told (ChatTiles' TilesCtx): each tab's element, title and mark, and
// what a click, a drag or a split does to the tiles.
import i18n from "i18next";
import { House } from "lucide-react";
import type { ChatRun } from "../../../shared/projects";
import { askConfirm } from "../../Ask";
import { activate, evenOut, moveTab, resize, type Space } from "../../code/space";
import type { TilesCtx } from "../ChatTiles";
import { RunMark } from "../parts";
import { HOME } from "./types";

export function tilesCtx({
  space,
  setSpace,
  runs,
  chatOf,
  deleteOne,
  ...ctx
}: Pick<TilesCtx, "space" | "host" | "title" | "rename" | "entry" | "go" | "close" | "add"> & {
  setSpace: (f: (s: Space) => Space) => void;
  runs: Record<string, ChatRun>;
  chatOf: (key: string) => string;
  deleteOne: (chat: string) => void;
}): TilesCtx {
  return {
    ...ctx,
    space,
    fixed: (key) => key === HOME,
    mark: (key) => (key === HOME ? <House className="cs-ico" /> : <RunMark run={runs[chatOf(key)]} />),
    activate: (key) => setSpace((s) => activate(s, key)),
    focusGroup: (id) => setSpace((s) => (s.focus === id ? s : { ...s, focus: id })),
    remove: async (key) => {
      const ask = i18n.t("projects:overview.deleteConfirm", { title: ctx.title(key) });
      if (await askConfirm({ ask, ok: i18n.t("common:actions.delete"), danger: true })) deleteOne(chatOf(key));
    },
    move: (key, to) => {
      if (key !== HOME) setSpace((s) => moveTab(s, key, to));
    },
    resize: (split, i, where) => setSpace((s) => resize(s, split, i, where)),
    evenOut: (split, i) => setSpace((s) => evenOut(s, split, i)),
  };
}
