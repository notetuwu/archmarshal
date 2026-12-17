// The share dialog's field of addresses: the ones picked as chips inside it (Enter, comma, space or a paste of
// several adds them; Backspace in the empty field takes the last back), and the suggestions under it.
import { X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../Avatar";
import { clean, EMAIL_RE, splitAddresses } from "./email";
import { EmailSuggestions } from "./EmailSuggestions";

/** The field of addresses: chips inside it, and the suggestions under it (a popover, so the dialog never cuts it off). */
export function EmailChips({
  to,
  setTo,
  known,
  onBad,
  onSubmit,
  autoFocus,
}: {
  to: string[];
  setTo: (v: string[]) => void;
  known: string[];
  onBad: (email: string) => void;
  onSubmit: () => void;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation("share");
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null),
    field = useRef<HTMLInputElement>(null);
  const hits = useMemo(() => {
    const s = clean(typed);
    return known.filter((k) => !to.includes(k) && (!s || k.includes(s))).slice(0, 6);
  }, [known, to, typed]);
  const shown = open && hits.length > 0;
  useEffect(() => {
    setAt(0);
  }, [typed]);
  useEffect(() => {
    if (autoFocus) field.current?.focus();
  }, [autoFocus]);

  /** Adds what's typed (one address or several, by comma, semicolon or space); false when one isn't an address. */
  const add = (text = typed) => {
    const parts = splitAddresses(text);
    const bad = parts.find((p) => !EMAIL_RE.test(p));
    if (bad) {
      onBad(bad);
      return false;
    }
    const left = parts.filter((p, i) => !to.includes(p) && parts.indexOf(p) === i);
    if (left.length) setTo([...to, ...left]);
    setTyped("");
    return true;
  };
  const pick = (email: string) => {
    if (!to.includes(email)) setTo([...to, email]);
    setTyped("");
    field.current?.focus();
  };

  return (
    <div ref={box} className="dv-chips-field" onClick={() => field.current?.focus()}>
      {to.map((email) => (
        <span className="dv-chip" key={email} title={email}>
          <Avatar name={email} />
          <span>{email}</span>
          <button
            type="button"
            title={t("common:actions.remove")}
            onClick={(e) => {
              e.stopPropagation();
              setTo(to.filter((x) => x !== email));
              field.current?.focus();
            }}
          >
            <X />
          </button>
        </span>
      ))}
      <input
        ref={field}
        type="text"
        inputMode="email"
        value={typed}
        spellCheck={false}
        autoComplete="off"
        placeholder={to.length ? "" : t("manage.addPlaceholder")}
        aria-label={t("manage.addPlaceholder")}
        role="combobox"
        aria-expanded={shown}
        aria-autocomplete="list"
        onChange={(e) => {
          const v = e.target.value;
          if (/[,;\s]$/.test(v) && v.trim()) add(v);
          else {
            setTyped(v);
            setOpen(true);
          }
        }}
        onFocus={() => setOpen(true)}
        // (Leaving the field adds what's typed only when it's whole addresses: half of one stays, without a complaint.)
        onBlur={() => {
          setOpen(false);
          const parts = splitAddresses(typed);
          if (parts.length && parts.every((p) => EMAIL_RE.test(p))) add();
        }}
        onPaste={(e) => {
          const v = e.clipboardData.getData("text");
          if (/[,;\s]/.test(v.trim())) {
            e.preventDefault();
            add(typed + v);
          }
        }}
        onKeyDown={(e) => {
          if (shown && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setAt((a) => (a + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length);
            return;
          }
          if (e.key === "Escape" && shown) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
            return;
          }
          if (e.key === "Enter") {
            e.preventDefault();
            if (shown && typed) {
              pick(hits[at]);
              return;
            }
            if (typed.trim()) {
              add();
              return;
            }
            if (to.length) onSubmit();
            return;
          }
          if (e.key === "Tab" && shown && typed) {
            e.preventDefault();
            pick(hits[at]);
            return;
          }
          if (e.key === "Backspace" && !typed && to.length) setTo(to.slice(0, -1));
        }}
      />
      {shown && <EmailSuggestions anchor={box} hits={hits} at={at} reflow={to.length} onHover={setAt} onPick={pick} />}
    </div>
  );
}
