// The repository's commit graph (useGraph.ts reads it): a row per commit, its files under an unfolded one, a card
// with the whole message for the one pointed at, its menu, and the branch picker for a branch made from it.
import { useEffect, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { LoaderCircle } from "lucide-react";
import type { GitCommit } from "../../../../shared/code";
import type { Place } from "../../git-menu";
import type { GraphCommit } from "../../git-types";
import { BranchPicker } from "../branches/BranchPicker";
import type { PickMode } from "../common";
import { LW, MAX_LANES, type HistoryProps } from "./common";
import { CommitCard } from "./CommitCard";
import { CommitFiles, CommitRow } from "./CommitRow";
import { HistoryMenu } from "./HistoryMenu";
import { useGraph } from "./useGraph";

export function Graph({
  root,
  status,
  onCommitFile,
  run,
  all,
  locate,
  again,
}: HistoryProps & {
  all: boolean;
  locate: MutableRefObject<(() => void) | null>;
  again: MutableRefObject<(() => void) | null>;
}) {
  const { t } = useTranslation("codeTools");
  const { rows, error, more, reading, flow, open, info, flash, list, end, older, unfold } = useGraph(
    root,
    all,
    status.sig,
    locate,
    again,
  );
  const [menu, setMenu] = useState<{ at: Place; c: GraphCommit } | null>(null);
  const [pick, setPick] = useState<{ at: Place; mode: PickMode; from?: { ref: string; label: string } } | null>(null);
  const [card, setCard] = useState<{ c: GraphCommit; x: number; y: number } | null>(null);
  const hoverT = useRef(0);
  const asCommit = (c: GraphCommit): GitCommit => ({
    id: c.id,
    short: c.id.slice(0, 7),
    subject: c.subject,
    author: c.author,
    at: c.at,
  });
  const point = (c: GraphCommit, el: HTMLElement) => {
    clearTimeout(hoverT.current);
    hoverT.current = window.setTimeout(() => {
      const r = el.getBoundingClientRect();
      setCard({ c, x: r.left + 24, y: r.bottom + 2 });
    }, 650);
  };
  const leave = () => {
    clearTimeout(hoverT.current);
    setCard(null);
  };
  useEffect(() => () => clearTimeout(hoverT.current), []);

  if (error)
    return (
      <div className="cs-note warn">
        <span>{error}</span>
      </div>
    );
  if (!rows)
    return (
      <div className="cs-note">
        <LoaderCircle className="spin" />
        <span>{t("history.loading")}</span>
      </div>
    );
  if (!rows.length)
    return (
      <div className="cs-note">
        <span>{status.unborn ? t("history.noCommitsYet") : t("history.noCommits")}</span>
      </div>
    );
  const items: ReactNode[] = [];
  for (const row of rows) {
    const c = row.c,
      isIn = flow.in.has(c.id),
      on = open === c.id;
    items.push(
      <CommitRow
        key={c.id}
        row={row}
        isIn={isIn}
        isOut={flow.out.has(c.id)}
        on={on}
        flash={flash === c.id}
        upstream={status.upstream}
        list={list}
        onUnfold={() => unfold(c)}
        onPoint={(el) => point(c, el)}
        onLeave={leave}
        onMenu={(at) => setMenu({ at, c })}
      />,
    );
    if (on)
      items.push(
        <CommitFiles
          key={`${c.id}:files`}
          row={row}
          info={info}
          onCommitFile={onCommitFile}
          asCommit={() => asCommit(c)}
        />,
      );
  }
  const m = menu?.c;
  // (Every row at least as wide as the widest graph and some of its subject, so they line up when it scrolls sideways.)
  const lanes = Math.min(Math.max(...rows.map((r) => r.width)), MAX_LANES);
  return (
    <div
      className="gt-graph"
      ref={list}
      onScroll={leave}
      style={{ "--gt-lanes": `${lanes * LW + 4}px` } as CSSProperties}
    >
      {items}
      <div ref={end} className="gt-end">
        {more ? (
          reading ? (
            <>
              <LoaderCircle className="spin" /> {t("history.loadingOlder")}
            </>
          ) : (
            <button type="button" className="link-btn" onClick={() => void older()}>
              {t("history.showOlder")}
            </button>
          )
        ) : null}
      </div>
      {menu && m && (
        <HistoryMenu
          at={menu.at}
          m={m}
          branch={status.branch || "HEAD"}
          run={run}
          close={() => setMenu(null)}
          onNewBranch={(from) => {
            setPick({ at: menu.at, mode: "name", from });
            setMenu(null);
          }}
        />
      )}
      {pick && (
        <BranchPicker
          root={root}
          status={status}
          at={pick.at}
          mode={pick.mode}
          from={pick.from}
          onClose={() => setPick(null)}
          run={run}
        />
      )}
      {card && (
        <CommitCard
          {...card}
          upstream={status.upstream}
          incoming={flow.in.has(card.c.id)}
          outgoing={flow.out.has(card.c.id)}
        />
      )}
    </div>
  );
}
