// A field for addresses in the compose window, suggesting people (the account's contacts) as they're typed.
import { useMemo, useState } from "react";
import type { Contact } from "./types";

/** A field for addresses that suggests people as they're typed (the last one after a comma). */
export function Addresses({
  name,
  value,
  onChange,
  contacts,
  placeholder,
}: {
  name?: string;
  value: string;
  onChange: (v: string) => void;
  contacts: Contact[];
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const cut = value.lastIndexOf(",") + 1,
    typed = value.slice(cut).trim().toLowerCase();
  const hits = useMemo(
    () =>
      typed.length < 1
        ? []
        : contacts
            .filter(
              (c) =>
                !value.slice(0, cut).toLowerCase().includes(c.address.toLowerCase()) &&
                (c.address.toLowerCase().includes(typed) || c.name.toLowerCase().includes(typed)),
            )
            .slice(0, 6),
    [typed, contacts, value, cut],
  );
  const pick = (c: Contact) => {
    onChange(
      `${value.slice(0, cut)}${cut ? " " : ""}${c.name ? `${/^[\w .'-]+$/.test(c.name) ? c.name : `"${c.name.replace(/"/g, "")}"`} <${c.address}>` : c.address}, `,
    );
    setOpen(false);
  };
  return (
    <span className="addr">
      <input
        name={name}
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setAt(0);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open || !hits.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setAt((a) => (a + 1) % hits.length);
          }
          if (e.key === "ArrowUp") {
            e.preventDefault();
            setAt((a) => (a + hits.length - 1) % hits.length);
          }
          if (e.key === "Enter" || e.key === "Tab") {
            e.preventDefault();
            pick(hits[at]);
          }
          if (e.key === "Escape") setOpen(false);
        }}
      />
      {open && hits.length > 0 && (
        <span className="addr-menu">
          {hits.map((c, i) => (
            <button
              type="button"
              key={c.address}
              className={i === at ? "on" : ""}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(c);
              }}
            >
              <b>{c.name || c.address}</b>
              {c.name && <span>{c.address}</span>}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
