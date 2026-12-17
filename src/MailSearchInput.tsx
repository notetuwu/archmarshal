// Mail's search box, with suggestions for Gmail's search words while typing: the words themselves ("fr" → from:),
// then what fits after one: people the account writes with after from:/to:/cc:/bcc:, the options after has:/is:/in:/
// category:, the person's labels, sizes, ages and dates. ↑↓ to pick, Tab or Enter to take, Esc to close. Enter
// only takes a suggestion that was picked with the arrows while a search word is still being typed, so a plain word
// like "in" can still be searched for.
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { api } from "./api";
import { formatNumber } from "./i18n/format";

interface Item {
  text: string;
  label: ReactNode;
  hint?: string;
  /** A search word: it's followed by its value, not a space. */ more?: boolean;
}
interface Person {
  name: string;
  address: string;
}

/** Gmail's search words, and the key of the hint beside each. */
const OPS: [string, string][] = [
  ["from", "suggest.op.from"],
  ["to", "suggest.op.to"],
  ["cc", "suggest.op.cc"],
  ["bcc", "suggest.op.bcc"],
  ["subject", "suggest.op.subject"],
  ["has", "suggest.op.has"],
  ["is", "suggest.op.is"],
  ["in", "suggest.op.in"],
  ["label", "suggest.op.label"],
  ["category", "suggest.op.category"],
  ["filename", "suggest.op.filename"],
  ["newer_than", "suggest.op.newerThan"],
  ["older_than", "suggest.op.olderThan"],
  ["after", "suggest.op.after"],
  ["before", "suggest.op.before"],
  ["larger", "suggest.op.larger"],
  ["smaller", "suggest.op.smaller"],
  ["list", "suggest.op.list"],
  ["deliveredto", "suggest.op.deliveredTo"],
];
const PEOPLE = new Set(["from", "to", "cc", "bcc", "deliveredto", "list"]);
/** What can follow a search word, and the key of its hint ("" for none). */
const NONE = "";
const VALUES: Record<string, [string, string][]> = {
  has: [
    ["attachment", "suggest.value.attachment"],
    ["drive", "suggest.value.drive"],
    ["document", "suggest.value.document"],
    ["spreadsheet", "suggest.value.spreadsheet"],
    ["presentation", "suggest.value.presentation"],
    ["youtube", "suggest.value.youtube"],
    ["userlabels", "suggest.value.userLabels"],
    ["nouserlabels", "suggest.value.noUserLabels"],
    ["yellow-star", "suggest.value.yellowStar"],
  ],
  is: [
    ["unread", NONE],
    ["read", NONE],
    ["starred", NONE],
    ["important", NONE],
    ["snoozed", NONE],
    ["muted", NONE],
  ],
  in: [
    ["inbox", NONE],
    ["sent", NONE],
    ["drafts", NONE],
    ["spam", NONE],
    ["trash", "suggest.value.trash"],
    ["anywhere", "suggest.value.anywhere"],
    ["snoozed", NONE],
    ["chats", NONE],
  ],
  category: [
    ["primary", NONE],
    ["promotions", NONE],
    ["social", NONE],
    ["updates", NONE],
    ["forums", NONE],
    ["reservations", NONE],
    ["purchases", NONE],
  ],
  filename: [
    ["pdf", NONE],
    ["docx", NONE],
    ["xlsx", NONE],
    ["pptx", NONE],
    ["jpg", NONE],
    ["png", NONE],
    ["zip", NONE],
    ["ics", "suggest.value.ics"],
  ],
  newer_than: [
    ["1d", "suggest.value.day"],
    ["7d", "suggest.value.week"],
    ["1m", "suggest.value.month"],
    ["3m", "suggest.value.threeMonths"],
    ["1y", "suggest.value.year"],
  ],
  older_than: [
    ["7d", "suggest.value.week"],
    ["1m", "suggest.value.month"],
    ["6m", "suggest.value.sixMonths"],
    ["1y", "suggest.value.year"],
    ["2y", "suggest.value.twoYears"],
  ],
  larger: [
    ["1M", NONE],
    ["5M", NONE],
    ["10M", NONE],
    ["20M", NONE],
  ],
  smaller: [
    ["100K", NONE],
    ["1M", NONE],
    ["5M", NONE],
  ],
};
/** Sizes as the language writes them, beside larger:/smaller:. */
const SIZES: Record<string, [number, string]> = {
  "100K": [100, "kilobyte"],
  "1M": [1, "megabyte"],
  "5M": [5, "megabyte"],
  "10M": [10, "megabyte"],
  "20M": [20, "megabyte"],
};
const ymd = (d: Date) =>
  `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
function dates(): [string, string][] {
  const ago = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return d;
  };
  return [
    [ymd(new Date()), "suggest.value.today"],
    [ymd(ago(1)), "suggest.value.yesterday"],
    [ymd(ago(7)), "suggest.value.weekAgo"],
    [ymd(ago(30)), "suggest.value.monthAgo"],
    [ymd(new Date(new Date().getFullYear(), 0, 1)), "suggest.value.yearStart"],
  ];
}
const labelWord = (name: string) => name.toLowerCase().replace(/[\s/&]+/g, "-");

interface Props {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  /** Off while the model searches by description: there the words are plain. */
  enabled: boolean;
  /** The accounts whose people are suggested, and the label names. */
  accounts: string[];
  labels: string[];
}

export function MailSearchInput({ value, onChange, placeholder, enabled, accounts, labels }: Props) {
  const { t } = useTranslation("mail");
  /** A hint for the list: its key in words, a size as the language writes it, else nothing. */
  const hint = (v: string, k: string) =>
    k ? t(k) : SIZES[v] ? formatNumber(SIZES[v][0], { style: "unit", unit: SIZES[v][1] }) : "";
  const box = useRef<HTMLInputElement>(null);
  const [caret, setCaret] = useState(0);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const [people, setPeople] = useState<Person[] | null>(null);
  const asked = useRef("");

  const before = value.slice(0, caret),
    start = before.search(/\S*$/),
    token = before.slice(start);
  const word = token.match(/^(-?)([a-z_]+):(.*)$/i);
  const op = word?.[2].toLowerCase() || "";

  // The people for from:/to: are asked for once one of those is typed (and again when the accounts change).
  const key = accounts.join(",");
  useEffect(() => {
    if (!enabled || !PEOPLE.has(op) || asked.current === key) return;
    asked.current = key;
    setPeople(null);
    Promise.all(
      accounts.map((a) =>
        api<Person[]>(`/api/mail/contacts?${new URLSearchParams({ account: a })}`).catch(() => [] as Person[]),
      ),
    ).then((lists) => {
      const seen = new Map<string, Person>();
      for (const p of [...accounts.map((a) => ({ name: "me", address: a })), ...lists.flat()])
        if (!seen.has(p.address.toLowerCase())) seen.set(p.address.toLowerCase(), p);
      setPeople([...seen.values()]);
    });
  }, [enabled, op, key, accounts]);

  const items = useMemo((): Item[] => {
    if (!enabled) return [];
    if (word) {
      const neg = word[1],
        part = word[3].replace(/^"/, "").toLowerCase();
      const make = (v: string, hint = ""): Item => ({
        text: `${neg}${op}:${v}`,
        label: (
          <>
            <b>{op}:</b>
            {v}
          </>
        ),
        hint,
      });
      if (PEOPLE.has(op)) {
        if (!people) return [{ text: "", label: <span className="muted">{t("suggest.lookingUp")}</span> }];
        return people
          .filter((p) => `${p.name} ${p.address}`.toLowerCase().includes(part))
          .slice(0, 8)
          .map((p) => ({
            text: `${neg}${op}:${p.address}`,
            label: <>{accounts.includes(p.address) ? t("me") : p.name || p.address}</>,
            hint: p.name ? p.address : "",
          }));
      }
      const list =
        op === "label"
          ? labels.map((l): [string, string] => [labelWord(l), l])
          : (op === "after" || op === "before" ? dates() : VALUES[op] || []).map(([v, k]): [string, string] => [
              v,
              hint(v, k),
            ]);
      return list
        .filter(
          ([v, h]) => (v.toLowerCase().includes(part) || h.toLowerCase().includes(part)) && v.toLowerCase() !== part,
        )
        .slice(0, 10)
        .map(([v, h]) => make(v, h));
    }
    // A search word being typed (two letters at least, so plain words aren't interrupted), or, in an empty box, the common ones.
    const bare = token.replace(/^-/, "").toLowerCase();
    if (!value.trim())
      return OPS.slice(0, 9).map(([o, h]) => ({ text: `${o}:`, label: <b>{o}:</b>, hint: t(h), more: true }));
    if (bare.length < 2) return [];
    return OPS.filter(([o]) => o.startsWith(bare) && o !== bare)
      .slice(0, 8)
      .map(([o, h]) => ({
        text: `${token.startsWith("-") ? "-" : ""}${o}:`,
        label: <b>{o}:</b>,
        hint: t(h),
        more: true,
      }));
  }, [enabled, word, op, people, labels, token, value, t]); // eslint-disable-line react-hooks/exhaustive-deps

  // (Past a colon the intent is clear, so the first suggestion is ready to take; before one, only once picked.)
  useEffect(() => {
    setAt(word && items[0]?.text ? 0 : -1);
  }, [token, items.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const showing = open && items.length > 0;
  function take(item: Item) {
    if (!item.text) return;
    const rest = value.slice(caret).replace(/^\S*/, "");
    const lead = value.slice(0, start) + item.text + (item.more ? "" : " ");
    const next = lead + rest.replace(/^ /, "");
    onChange(next);
    setOpen(true);
    requestAnimationFrame(() => {
      const el = box.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(lead.length, lead.length);
      setCaret(lead.length);
    });
  }
  const sync = () => setCaret(box.current?.selectionStart ?? value.length);

  return (
    <span className="mail-search-field">
      <input
        ref={box}
        value={value}
        spellCheck={false}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={showing}
        aria-autocomplete="list"
        onChange={(e) => {
          onChange(e.target.value);
          setCaret(e.target.selectionStart ?? e.target.value.length);
          setOpen(true);
        }}
        onFocus={() => {
          sync();
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onClick={sync}
        onKeyUp={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") sync();
        }}
        onKeyDown={(e) => {
          if (!showing) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setAt((i) => (i + 1) % items.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setAt((i) => (i <= 0 ? items.length - 1 : i - 1));
          } else if (e.key === "Escape") {
            e.preventDefault();
            setOpen(false);
          } else if (e.key === "Tab" && !e.shiftKey) {
            e.preventDefault();
            take(items[Math.max(0, at)]);
          } else if (e.key === "Enter" && at >= 0 && items[at]?.text) {
            e.preventDefault();
            take(items[at]);
          }
        }}
      />
      {showing && (
        <div className="mail-suggest" role="listbox">
          {items.map((it, i) => (
            <button
              type="button"
              key={`${it.text}${i}`}
              role="option"
              aria-selected={i === at}
              className={i === at ? "on" : ""}
              disabled={!it.text}
              onMouseDown={(e) => {
                e.preventDefault();
                take(it);
              }}
              onMouseEnter={() => it.text && setAt(i)}
            >
              <span>{it.label}</span>
              {it.hint && <small>{it.hint}</small>}
            </button>
          ))}
          <div className="mail-suggest-foot">
            <Trans t={t} i18nKey="suggest.keys" components={{ kbd: <kbd /> }} />
          </div>
        </div>
      )}
    </span>
  );
}
