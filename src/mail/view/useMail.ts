// Mail's page state, put together from its hooks: the place, the account and the search; the list; the conversation
// being read and its translation; the email being written; the chat beside; the phone's drawer; the toast; and what
// a card in the chat or the chat's mail tools ask.
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PortalView } from "../../../shared/mail-desk";
import { emptyDraft } from "../compose";
import { PLACES } from "../places";
import type { MailTarget } from "../types";
import { useAlerts } from "./useAlerts";
import { useMailActions } from "./useMailActions";
import { useMailDesk } from "./useMailDesk";
import { useMailList } from "./useMailList";
import { useMailReport } from "./useMailReport";
import { useOpenThread } from "./useOpenThread";
import { usePhoneSlot } from "./usePhoneSlot";
import { useReader } from "./useReader";
import { useSide } from "./useSide";
import { useToast } from "./useToast";
import { useTranslate } from "./useTranslate";
import { useWriting } from "./useWriting";

interface Given {
  hidden: boolean;
  phone?: boolean;
  target: MailTarget | null;
  model: string;
  unread: number;
  onView?: (view: PortalView) => void;
}

export function useMail({ hidden, phone, target, model, unread, onView }: Given) {
  const { t } = useTranslation("mail");
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [smart, setSmart] = useState(false);
  const [box, setBox] = useState("INBOX");
  /** Mail → Subscriptions, in place of the list and the conversation. */
  const [subs, setSubs] = useState(false);
  const [account, setAccount] = useState("");
  const { list, setList, counts, setCounts, labels, checked, loading, error, load } = useMailList(
    q,
    box,
    account,
    hidden,
    unread,
  );
  const tx = useTranslate(model);
  const reader = useReader(tx);
  const { open, setOpen, thread } = reader;
  const writes = useWriting();
  const { writing, compose, composeRef, opening, composeTick, setAsking } = writes;
  const { side, setSide, chatting, askChat } = useSide(thread);
  const { slot, acctSheet, setAcctSheet, drawer } = usePhoneSlot(phone);
  const { note, setNote, say } = useToast();
  const { notify, alerts } = useAlerts(say);
  const actions = useMailActions({ setList, setCounts, setThread: reader.setThread, setOpen, say, load, compose });

  const accounts = useMemo(() => list?.accounts.filter((a) => !a.expired) || [], [list]);
  const canWrite = (email: string) => accounts.some((a) => a.email === email && !a.readOnly);
  const senders = accounts.filter((a) => !a.readOnly).map((a) => a.email);
  const one = account || (accounts.length === 1 ? accounts[0].email : "");
  const write = () => compose(emptyDraft(senders.includes(account) ? account : senders[0] || ""));
  /** A search: Gmail's own words, or (Ask) a description, which the chat looks for and shows in the list. */
  function search() {
    const text = typed.trim();
    if (!smart) {
      setQ(text);
      return;
    }
    if (!text) return;
    askChat(t("search.askPrompt", { text }));
    setTyped("");
  }
  const go = (patch: { box?: string; account?: string }) => {
    drawer(false);
    if (patch.box !== undefined) setSubs(false);
    setTyped("");
    setQ("");
    if (patch.box !== undefined) setBox(patch.box);
    if (patch.account !== undefined) {
      setAccount(patch.account);
      if (/^Label_/.test(patch.box ?? box)) setBox("INBOX");
    }
  };

  // What a card in the chat asked for: an email to show, or a draft to open.
  useEffect(() => {
    if (!target) return;
    if (target.compose)
      compose({ ...emptyDraft(target.compose.account || ""), ...target.compose, quote: !!target.compose.reply });
    if (target.compose?.thread && target.compose.account)
      setOpen({ account: target.compose.account, id: target.compose.thread });
    else if (target.account && target.id) setOpen({ account: target.account, message: target.id });
  }, [target]);
  // The place in English for the model (and the chat's mail tools), and as the person reads it.
  const placeOf = PLACES.find(([id]) => id === box),
    labelName = labels[one]?.find((l) => l.id === box)?.name;
  const place = q ? "Search" : placeOf?.[1] || labelName || "Mail";
  const placeShown = q ? t("places.search") : placeOf ? t(placeOf[2]) : labelName || t("places.mail");
  const boxUnread = box === "INBOX" && !q ? (account ? counts.by[account] || 0 : counts.total) : 0;

  const reportNow = useMailReport({ onView, list, thread, open, subs, q, place, composeRef, writing, composeTick });
  useMailDesk({
    setSubs,
    setSmart,
    setAccount,
    setTyped,
    setQ,
    reader,
    load,
    setAsking,
    reportNow,
    composeRef,
    opening,
    compose,
  });
  useOpenThread({ reader, box, list, setList, setCounts, setSide, continueDraft: actions.continueDraft });
  return {
    typed,
    setTyped,
    q,
    setQ,
    smart,
    setSmart,
    box,
    subs,
    setSubs,
    account,
    setAccount,
    search,
    go,
    one,
    place,
    placeShown,
    list,
    counts,
    labels,
    checked,
    loading,
    error,
    load,
    accounts,
    canWrite,
    senders,
    boxUnread,
    tx,
    reader,
    open,
    setOpen,
    thread,
    actions,
    writes,
    write,
    side,
    setSide,
    chatting,
    askChat,
    slot,
    acctSheet,
    setAcctSheet,
    drawer,
    note,
    setNote,
    say,
    notify,
    alerts,
  };
}
