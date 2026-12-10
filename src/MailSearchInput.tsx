// Mail's search box, with suggestions for Gmail's search words while typing: the words themselves ("fr" → from:),
// then what fits after one: people the account writes with after from:/to:/cc:/bcc:, the options after has:/is:/in:/
// category:, the person's labels, sizes, ages and dates. ↑↓ to pick, Tab or Enter to take, Esc to close. Enter
// only takes a suggestion that was picked with the arrows while a search word is still being typed, so a plain word
// like "in" can still be searched for.
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";

interface Item { text: string; label: ReactNode; hint?: string; /** A search word: it's followed by its value, not a space. */ more?: boolean }
interface Person { name: string; address: string }

const OPS: [string, string][] = [
  ["from", "sender"], ["to", "recipient"], ["cc", "copied to"], ["bcc", "blind copied to"], ["subject", "words in the subject"],
  ["has", "attachment, drive, star…"], ["is", "unread, starred, important…"], ["in", "inbox, sent, spam, anywhere…"], ["label", "one of your labels"],
  ["category", "primary, promotions, social…"], ["filename", "attachment name or type"], ["newer_than", "younger than (7d, 3m, 1y)"],
  ["older_than", "older than (7d, 3m, 1y)"], ["after", "after a date"], ["before", "before a date"], ["larger", "bigger than (5M)"], ["smaller", "smaller than"],
  ["list", "sent to a mailing list"], ["deliveredto", "delivered to an address"],
];
const PEOPLE = new Set(["from", "to", "cc", "bcc", "deliveredto", "list"]);
const VALUES: Record<string, [string, string][]> = {
  has: [["attachment", "has files attached"], ["drive", "a Google Drive link"], ["document", "a Google Doc"], ["spreadsheet", "a Google Sheet"], ["presentation", "Google Slides"], ["youtube", "a YouTube video"], ["userlabels", "has one of your labels"], ["nouserlabels", "has none of your labels"], ["yellow-star", "yellow star"]],
  is: [["unread", ""], ["read", ""], ["starred", ""], ["important", ""], ["snoozed", ""], ["muted", ""]],
  in: [["inbox", ""], ["sent", ""], ["drafts", ""], ["spam", ""], ["trash", "the bin"], ["anywhere", "including spam and the bin"], ["snoozed", ""], ["chats", ""]],
  category: [["primary", ""], ["promotions", ""], ["social", ""], ["updates", ""], ["forums", ""], ["reservations", ""], ["purchases", ""]],
  filename: [["pdf", ""], ["docx", ""], ["xlsx", ""], ["pptx", ""], ["jpg", ""], ["png", ""], ["zip", ""], ["ics", "calendar invites"]],
  newer_than: [["1d", "a day"], ["7d", "a week"], ["1m", "a month"], ["3m", "three months"], ["1y", "a year"]],
  older_than: [["7d", "a week"], ["1m", "a month"], ["6m", "six months"], ["1y", "a year"], ["2y", "two years"]],
  larger: [["1M", "1 MB"], ["5M", "5 MB"], ["10M", "10 MB"], ["20M", "20 MB"]],
  smaller: [["100K", "100 KB"], ["1M", "1 MB"], ["5M", "5 MB"]],
};
const ymd = (d: Date) => `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
function dates(): [string, string][] {
  const ago = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
  return [[ymd(new Date()), "today"], [ymd(ago(1)), "yesterday"], [ymd(ago(7)), "a week ago"], [ymd(ago(30)), "a month ago"], [ymd(new Date(new Date().getFullYear(), 0, 1)), "the start of this year"]];
}
const labelWord = (name: string) => name.toLowerCase().replace(/[\s/&]+/g, "-");

interface Props {
  value: string; onChange: (v: string) => void; placeholder: string;
  /** Off while the model searches by description: there the words are plain. */
  enabled: boolean;
  /** The accounts whose people are suggested, and the label names. */
  accounts: string[]; labels: string[];
}

export function MailSearchInput({ value, onChange, placeholder, enabled, accounts, labels }: Props) {
  const box = useRef<HTMLInputElement>(null);
  const [caret, setCaret] = useState(0);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const [people, setPeople] = useState<Person[] | null>(null);
  const asked = useRef("");

  const before = value.slice(0, caret), start = before.search(/\S*$/), token = before.slice(start);
  const word = token.match(/^(-?)([a-z_]+):(.*)$/i);
  const op = word?.[2].toLowerCase() || "";

  // The people for from:/to: are asked for once one of those is typed (and again when the accounts change).
  const key = accounts.join(",");
  useEffect(() => {
    if (!enabled || !PEOPLE.has(op) || asked.current === key) return;
    asked.current = key;
    setPeople(null);
    Promise.all(accounts.map((a) => api<Person[]>(`/api/mail/contacts?${new URLSearchParams({ account: a })}`).catch(() => [] as Person[]))).then((lists) => {
      const seen = new Map<string, Person>();
      for (const p of [...accounts.map((a) => ({ name: "me", address: a })), ...lists.flat()]) if (!seen.has(p.address.toLowerCase())) seen.set(p.address.toLowerCase(), p);
      setPeople([...seen.values()]);
    });
  }, [enabled, op, key, accounts]);

  const items = useMemo((): Item[] => {
    if (!enabled) return [];
    if (word) {
      const neg = word[1], part = word[3].replace(/^"/, "").toLowerCase();
      const make = (v: string, hint = ""): Item => ({ text: `${neg}${op}:${v}`, label: <><b>{op}:</b>{v}</>, hint });
      if (PEOPLE.has(op)) {
        if (!people) return [{ text: "", label: <span className="muted">Looking up people…</span> }];
        return people.filter((p) => `${p.name} ${p.address}`.toLowerCase().includes(part)).slice(0, 8).map((p) => ({ text: `${neg}${op}:${p.address}`, label: <>{p.name || p.address}</>, hint: p.name ? p.address : "" }));
      }
      const list = op === "label" ? labels.map((l): [string, string] => [labelWord(l), l]) : op === "after" || op === "before" ? dates() : VALUES[op] || [];
      return list.filter(([v, h]) => (v.toLowerCase().includes(part) || h.toLowerCase().includes(part)) && v.toLowerCase() !== part).slice(0, 10).map(([v, h]) => make(v, h));
    }
    // A search word being typed (two letters at least, so plain words aren't interrupted), or, in an empty box, the common ones.
    const bare = token.replace(/^-/, "").toLowerCase();
    if (!value.trim()) return OPS.slice(0, 9).map(([o, h]) => ({ text: `${o}:`, label: <b>{o}:</b>, hint: h, more: true }));
    if (bare.length < 2) return [];
    return OPS.filter(([o]) => o.startsWith(bare) && o !== bare).slice(0, 8).map(([o, h]) => ({ text: `${token.startsWith("-") ? "-" : ""}${o}:`, label: <b>{o}:</b>, hint: h, more: true }));
  }, [enabled, word, op, people, labels, token, value]);

  // (Past a colon the intent is clear, so the first suggestion is ready to take; before one, only once picked.)
  useEffect(() => { setAt(word && items[0]?.text ? 0 : -1); }, [token, items.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const showing = open && items.length > 0;
  function take(item: Item) {
    if (!item.text) return;
    const rest = value.slice(caret).replace(/^\S*/, "");
    const lead = value.slice(0, start) + item.text + (item.more ? "" : " ");
    const next = lead + rest.replace(/^ /, "");
    onChange(next);
    setOpen(true);
    requestAnimationFrame(() => { const el = box.current; if (!el) return; el.focus(); el.setSelectionRange(lead.length, lead.length); setCaret(lead.length); });
  }
  const sync = () => setCaret(box.current?.selectionStart ?? value.length);

  return (
    <span className="mail-search-field">
      <input ref={box} value={value} spellCheck={false} placeholder={placeholder} autoComplete="off" role="combobox" aria-expanded={showing} aria-autocomplete="list"
        onChange={(e) => { onChange(e.target.value); setCaret(e.target.selectionStart ?? e.target.value.length); setOpen(true); }}
        onFocus={() => { sync(); setOpen(true); }} onBlur={() => setOpen(false)} onClick={sync} onKeyUp={(e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") sync(); }}
        onKeyDown={(e) => {
          if (!showing) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setAt((i) => (i + 1) % items.length); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => (i <= 0 ? items.length - 1 : i - 1)); }
          else if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
          else if (e.key === "Tab" && !e.shiftKey) { e.preventDefault(); take(items[Math.max(0, at)]); }
          else if (e.key === "Enter" && at >= 0 && items[at]?.text) { e.preventDefault(); take(items[at]); }
        }} />
      {showing && (
        <div className="mail-suggest" role="listbox">
          {items.map((it, i) => (
            <button type="button" key={`${it.text}${i}`} role="option" aria-selected={i === at} className={i === at ? "on" : ""} disabled={!it.text}
              onMouseDown={(e) => { e.preventDefault(); take(it); }} onMouseEnter={() => it.text && setAt(i)}>
              <span>{it.label}</span>{it.hint && <small>{it.hint}</small>}
            </button>
          ))}
          <div className="mail-suggest-foot"><kbd>↑</kbd><kbd>↓</kbd> pick · <kbd>Tab</kbd> take · <kbd>Esc</kbd> close</div>
        </div>
      )}
    </span>
  );
}
