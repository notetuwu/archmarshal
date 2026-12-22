// Under the Overview's message box: where you left off (the chats and files opened last), then all the chats, found
// and sorted, grouped by what they need.
import { askConfirm } from "../../Ask";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { TriangleAlert } from "lucide-react";
import { kept } from "../../code/files";
import { CARDS, needsYou, REST, SORTS, standing, type Sort } from "./helpers";
import type { HomeProps, PChat } from "./types";
import { ChatRow } from "./ChatRow";
import { FindChats } from "./FindChats";
import { Files } from "./Files";
import { RecentCards } from "./RecentCards";
import { SortMenu } from "./SortMenu";

/** Under the message box: where you left off, then all the chats by what they need. */
export function Overview({
  project,
  runs,
  loops,
  models,
  family,
  opened,
  left,
  inSight,
  files,
  onOpen,
  onBeside,
  onOpenFile,
  onRename,
  onDelete,
}: HomeProps) {
  const { t } = useTranslation("projects");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>(() => {
    const s = kept.get<string>("portal-pj-sort", "active");
    return SORTS.some((k) => k === s) ? (s as Sort) : "active";
  });
  const [all, setAll] = useState(false);
  const [naming, setNaming] = useState("");
  const [trouble, setTrouble] = useState("");

  const modelName = (id?: string) => (id ? models.models.find((m) => m.id === id)?.name || id : "");
  const unseen = (c: PChat) => {
    const r = runs[c.id],
      seen = opened[c.id] ?? left;
    return !!r && r.state === "idle" && !!seen && r.since > seen && !inSight.has(c.id);
  };
  const st = (c: PChat) => standing(c, runs[c.id], loops[c.id], unseen(c));
  const activeAt = (c: PChat) =>
    Math.max(c.updatedAt, runs[c.id]?.state && runs[c.id].state !== "idle" ? runs[c.id].since : 0);
  const order = (a: PChat, b: PChat) =>
    sort === "name"
      ? (a.title || "").localeCompare(b.title || "", undefined, { sensitivity: "base" })
      : sort === "opened"
        ? (opened[b.id] || 0) - (opened[a.id] || 0) || activeAt(b) - activeAt(a)
        : activeAt(b) - activeAt(a);

  if (!project.chats.length)
    return (
      <div className="pj-ov">
        <p className="pj-ov-empty">{t("overview.empty")}</p>
        {files.length > 0 && <Files files={files} onOpenFile={onOpenFile} />}
      </div>
    );

  // Pick up where you left off: the chats opened last (helpers too: one may have been opened on its own).
  const recent = project.chats
    .filter((c) => opened[c.id])
    .sort((a, b) => opened[b.id] - opened[a.id])
    .slice(0, CARDS);
  // All the chats, found and sorted, grouped by what they need.
  const q = query.trim().toLowerCase();
  const hit = (c: PChat) =>
    !q || (c.title || t("page.newChat")).toLowerCase().includes(q) || !!c.last?.text.toLowerCase().includes(q);
  const shownOwn = family.own.filter((c) => hit(c) || (family.of.get(c.id) || []).some(hit)).sort(order);
  const kindsOf = (c: PChat) => [c, ...(family.of.get(c.id) || [])].map((x) => st(x).kind);
  const groups: [id: string, name: string, list: PChat[]][] = [
    ["needs", t("overview.needsYou"), shownOwn.filter((c) => needsYou(kindsOf(c)))],
    ["working", t("overview.working"), shownOwn.filter((c) => !needsYou(kindsOf(c)) && kindsOf(c).includes("working"))],
    ["rest", t("overview.rest"), shownOwn.filter((c) => !needsYou(kindsOf(c)) && !kindsOf(c).includes("working"))],
  ];
  const del = async (c: PChat) => {
    const title = c.title || t("page.newChat");
    if (
      !(await askConfirm({
        ask:
          c.place.kind === "worktree" && !c.place.ended
            ? t("overview.deleteCopyConfirm", { title })
            : t("overview.deleteConfirm", { title }),
        ok: t("common:actions.delete"),
        danger: true,
      }))
    )
      return;
    setTrouble("");
    try {
      await onDelete(c.id);
    } catch (e) {
      setTrouble(t("overview.deleteError", { error: (e as Error).message }));
    }
  };

  const rowProps = {
    st,
    activeAt,
    modelName,
    runs,
    opened,
    inSight,
    sort,
    naming,
    setNaming,
    onOpen,
    onBeside,
    onRename,
    del,
  };

  return (
    <div className="pj-ov">
      <section className="pj-ov-sec" aria-label={t("overview.recent")}>
        <h2>{t("overview.recent")}</h2>
        {recent.length ? (
          <RecentCards
            recent={recent}
            st={st}
            activeAt={activeAt}
            modelName={modelName}
            runs={runs}
            opened={opened}
            inSight={inSight}
            onOpen={onOpen}
            onBeside={onBeside}
            del={del}
          />
        ) : (
          <p className="pj-ov-empty small">{t("overview.recentEmpty")}</p>
        )}
        <Files files={files} onOpenFile={onOpenFile} />
      </section>

      <section className="pj-ov-sec" aria-label={t("overview.all")}>
        <div className="pj-ov-bar">
          <h2>
            {t("overview.all")} <span>{project.chats.length}</span>
          </h2>
          <FindChats query={query} setQuery={setQuery} />
          <SortMenu sort={sort} setSort={setSort} />
        </div>
        {trouble && (
          <p className="pj-ov-note">
            <TriangleAlert />
            <span>{trouble}</span>
          </p>
        )}
        {!shownOwn.length && <p className="pj-ov-empty small">{t("overview.noMatch", { query: query.trim() })}</p>}
        {groups.map(([id, name, list]) => {
          if (!list.length) return null;
          const top = id === "rest" && !all && !q ? list.slice(0, REST) : list;
          return (
            <div key={id} className={`pj-ov-group ${id}`}>
              <h3>
                {name}
                <span>{list.length}</span>
              </h3>
              {top.map((c) => {
                const helpers = (family.of.get(c.id) || []).filter((h) => !q || hit(h) || hit(c));
                return (
                  <div key={c.id} className="pj-over-row">
                    <ChatRow c={c} {...rowProps} />
                    {helpers.length > 0 && (
                      <div className="pj-ov-helpers" aria-label={t("overview.helpersAria")}>
                        {helpers.map((h) => (
                          <ChatRow key={h.id} c={h} helper {...rowProps} />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              {top.length < list.length && (
                <button type="button" className="link-btn pj-over-more" onClick={() => setAll(true)}>
                  {t("overview.showAll", { count: list.length })}
                </button>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}
