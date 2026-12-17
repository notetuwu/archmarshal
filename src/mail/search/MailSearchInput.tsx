// Mail's search box, with suggestions for Gmail's search words while typing: the words themselves ("fr" → from:),
// then what fits after one: people the account writes with after from:/to:/cc:/bcc:, the options after has:/is:/in:/
// category:, the person's labels, sizes, ages and dates. ↑↓ to pick, Tab or Enter to take, Esc to close. Enter
// only takes a suggestion that was picked with the arrows while a search word is still being typed, so a plain word
// like "in" can still be searched for.
import { useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { type Item, useSuggestions } from "./useSuggestions";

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
  const box = useRef<HTMLInputElement>(null);
  const [caret, setCaret] = useState(0);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const { items, word, token, start } = useSuggestions(value, caret, enabled, accounts, labels);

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
