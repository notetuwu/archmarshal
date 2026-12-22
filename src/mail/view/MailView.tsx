// Mail: the connected Gmail accounts as a mail client, shown once an account is connected (Settings → Accounts).
// A search bar across the top (Gmail's own search, or described in words for the model to find), a bar on the left
// with the accounts, the places and the labels, the conversations, and the opened one beside them, which never
// scrolls as a whole: the email being read fills what's left and scrolls by itself. Writing is ../compose; a
// chat about the open conversation opens as a panel on the right.
//
// An email's own layout is shown in a frame that can run nothing and, until asked, loads nothing from the internet
// (pictures in an email tell its sender that it was opened). Nothing is deleted for good: the bin is Gmail's.
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { PenLine } from "lucide-react";
import { useCommands } from "../../commands";
import { MailSubscriptions } from "../subscriptions/MailSubscriptions";
import { AccountSheet } from "./AccountSheet";
import { MailNav } from "./MailNav";
import { MailToast } from "./MailToast";
import type { Props } from "./props";
import { ReadPane } from "./ReadPane";
import { SearchBar } from "./SearchBar";
import { SidePanel } from "./SidePanel";
import { ThreadList } from "./ThreadList";
import { useMail } from "./useMail";
import { Writing } from "./Writing";

export function MailView({
  hidden,
  phone,
  target,
  models,
  model,
  onModel,
  scheme,
  unread,
  chat,
  onSettings,
  onView,
}: Props) {
  const { t } = useTranslation("mail");
  const el = useRef<HTMLDivElement>(null);
  const m = useMail({ hidden, phone, target, model, unread, onView });
  const { typed, setTyped, q, setQ, smart, setSmart, box, subs, setSubs, account, setAccount, search, go } = m;
  const { one, placeShown } = m;
  const { list, counts, labels, checked, loading, error, load, accounts, canWrite, senders, boxUnread } = m;
  const { tx, reader, open, setOpen, thread, actions, writes, write, side, setSide, chatting, askChat } = m;
  const { slot, acctSheet, setAcctSheet, drawer, note, setNote, say, notify, alerts } = m;
  useCommands(el, { "mail.write": senders.length ? () => write() : undefined });

  return (
    <div
      ref={el}
      className={`mail${open ? " reading" : ""}${chatting ? " chatting" : ""}${phone ? " phone" : ""}`}
      hidden={hidden}
    >
      <SearchBar
        phone={phone}
        smart={smart}
        setSmart={setSmart}
        typed={typed}
        setTyped={setTyped}
        q={q}
        setQ={setQ}
        search={search}
        go={go}
        account={account}
        accounts={accounts}
        labels={labels}
        onBurger={() => drawer(true)}
        onAccounts={() => setAcctSheet(true)}
      />

      {phone && (
        <button
          className="btn primary mail-write"
          disabled={!senders.length}
          title={senders.length ? t("nav.writeTip") : t("nav.reconnectTip")}
          aria-label={t("nav.write")}
          onClick={write}
        >
          <PenLine />
        </button>
      )}
      <MailNav
        phone={phone}
        slot={slot}
        senders={senders}
        account={account}
        accounts={accounts}
        counts={counts}
        subs={subs}
        q={q}
        box={box}
        boxUnread={boxUnread}
        one={one}
        labels={labels}
        notify={notify}
        alerts={alerts}
        go={go}
        onWrite={write}
        onSubs={() => {
          drawer(false);
          setSubs(true);
          setOpen(null);
          setSide((was) => (was ? { ...was, shown: false } : was));
        }}
        onSettings={onSettings}
      />

      {acctSheet && (
        <AccountSheet
          account={account}
          accounts={accounts}
          counts={counts}
          go={go}
          onClose={() => setAcctSheet(false)}
          onSettings={onSettings}
        />
      )}

      {subs && (
        <MailSubscriptions
          account={account}
          several={accounts.length > 1 && !account}
          canWrite={canWrite}
          onSearch={(text, acct) => {
            setSubs(false);
            setSmart(false);
            setTyped(text);
            setQ(text);
            if (accounts.length > 1) setAccount(acct);
          }}
        />
      )}

      {!subs && (
        <ThreadList
          placeShown={placeShown}
          boxUnread={boxUnread}
          checked={checked}
          loading={loading}
          error={error}
          load={load}
          list={list}
          thread={thread}
          q={q}
          account={account}
          accounts={accounts}
          onOpen={setOpen}
          onSettings={onSettings}
          box={box}
          canWrite={canWrite}
          move={actions.move}
        />
      )}

      {!subs && (
        <ReadPane
          reader={reader}
          tx={tx}
          actions={actions}
          canWrite={canWrite}
          labels={labels}
          scheme={scheme}
          model={model}
          chatting={chatting}
          askChat={askChat}
          closeSide={() => setSide((was) => was && { ...was, shown: false })}
        />
      )}

      {side && <SidePanel side={side} setSide={setSide} thread={thread} hidden={hidden} chat={chat} />}

      <Writing
        writes={writes}
        senders={senders}
        signatures={list?.signatures || {}}
        models={models}
        model={model}
        onModel={onModel}
        onSettings={onSettings}
        say={say}
        box={box}
        load={load}
        thread={thread}
        readThread={reader.readThread}
      />
      {note && <MailToast note={note} setNote={setNote} move={actions.move} />}
    </div>
  );
}
