// Mail → Subscriptions: the newsletters and mailing lists in the connected accounts (any sender whose mail has an
// unsubscribe header), the busiest first, to leave a few or all of them at once. Senders that take one click or an
// email are left from here; one that only has a web page gets a button that opens it. The work is subscriptions.ts.
import { useCallback, useEffect, useMemo, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, post, streamLines } from "../../api";
import { SubRow } from "./SubRow";
import { SubsBar } from "./SubsBar";
import { SubsHead } from "./SubsHead";
import { key, type Outcome, type Sub } from "./subs";

interface Props {
  account: string;
  several: boolean;
  canWrite: (email: string) => boolean;
  onSearch: (q: string, account: string) => void;
}

export function MailSubscriptions({ account, several, canWrite, onSearch }: Props) {
  const { t } = useTranslation("mail");
  const [subs, setSubs] = useState<Sub[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const [hideDone, setHideDone] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [archive, setArchive] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Record<string, Outcome>>({});

  const load = useCallback(
    async (fresh = false) => {
      setLoading(true);
      setError("");
      try {
        setSubs(
          await api<Sub[]>(
            `/api/mail/subscriptions?${new URLSearchParams({ account, ...(fresh ? { fresh: "1" } : {}) })}`,
          ),
        );
      } catch (e) {
        setError((e as Error).message);
      }
      setLoading(false);
    },
    [account],
  );
  useEffect(() => {
    setPicked(new Set());
    setResults({});
    load();
  }, [load]);

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return (subs || []).filter(
      (s) =>
        (!hideDone || !s.done || s.done.since || results[key(s)]) &&
        (!f || `${s.name} ${s.address} ${s.subject}`.toLowerCase().includes(f)),
    );
  }, [subs, filter, hideDone, results]);
  // What can be left from here: not done already, and not only by a web page (or by email from a read-only account).
  const leavable = (s: Sub) =>
    s.how !== "web" &&
    (!s.done || !!s.done.since) &&
    !results[key(s)]?.ok &&
    (s.how === "oneclick" || canWrite(s.account));
  const pickable = shown.filter(leavable);
  const chosen = (subs || []).filter((s) => picked.has(key(s)) && leavable(s));
  const all = pickable.length > 0 && pickable.every((s) => picked.has(key(s)));
  const doneCount = (subs || []).filter((s) => s.done && !s.done.since).length;
  const toggle = (s: Sub) =>
    setPicked((was) => {
      const next = new Set(was);
      if (next.has(key(s))) next.delete(key(s));
      else next.add(key(s));
      return next;
    });

  async function go() {
    setAsking(false);
    setBusy(true);
    const ctrl = new AbortController();
    try {
      await streamLines<{ type: string } & Partial<Outcome> & { error?: string }>(
        "/api/mail/unsubscribe",
        { picks: chosen.map(({ account, address }) => ({ account, address })), archive },
        (ev) => {
          if (ev.type === "result" && ev.address) {
            const r = ev as Outcome;
            setResults((was) => ({ ...was, [key(r)]: r }));
            if (r.ok)
              setPicked((was) => {
                const next = new Set(was);
                next.delete(key(r));
                return next;
              });
          }
          if (ev.type === "error") setError(ev.error || t("subs.error"));
        },
        ctrl.signal,
      );
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }
  function openPage(s: Sub, link: string) {
    window.open(link, "_blank", "noopener,noreferrer");
    post("/api/mail/unsubscribe/opened", { account: s.account, address: s.address }).catch(() => {});
    setResults((was) => ({
      ...was,
      [key(s)]: { account: s.account, address: s.address, ok: true, how: "web", text: t("subs.pageOpened") },
    }));
  }

  const sums = Object.values(results),
    okN = sums.filter((r) => r.ok && r.how !== "web").length,
    badN = sums.filter((r) => !r.ok).length;

  return (
    <div className="mail-subs">
      <SubsHead
        count={subs?.length ?? null}
        doneCount={doneCount}
        filter={filter}
        setFilter={setFilter}
        loading={loading}
        busy={busy}
        onRescan={() => load(true)}
      />
      <SubsBar
        all={all}
        pickable={pickable}
        chosen={chosen}
        picked={picked}
        setPicked={setPicked}
        busy={busy}
        doneCount={doneCount}
        hideDone={hideDone}
        setHideDone={setHideDone}
        archive={archive}
        setArchive={setArchive}
        asking={asking}
        setAsking={setAsking}
        go={go}
        okN={okN}
        badN={badN}
      />

      <div className="mail-items subs-items">
        {error && (
          <p className="warn mail-note">
            <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {error}
          </p>
        )}
        {!subs && loading && (
          <div className="empty">
            {t("subs.loading")}
            <br />
            <small className="muted">{t("subs.loadingHint")}</small>
          </div>
        )}
        {subs && !shown.length && !loading && (
          <div className="empty">
            {filter ? t("subs.noMatches") : subs.length ? t("subs.allDone") : t("subs.empty")}
          </div>
        )}
        {shown.map((s) => (
          <SubRow
            key={key(s)}
            s={s}
            r={results[key(s)]}
            can={leavable(s)}
            picked={picked.has(key(s))}
            busy={busy}
            several={several}
            canWrite={canWrite}
            toggle={toggle}
            openPage={openPage}
            onSearch={onSearch}
          />
        ))}
      </div>
    </div>
  );
}
