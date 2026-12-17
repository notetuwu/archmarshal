// Mail's search suggestions: the search words, the people the account writes with (asked for once from:/to: is
// typed), the values that fit after a word, the labels, sizes, ages and dates.
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api";
import { formatNumber } from "../../i18n/format";
import { OPS, PEOPLE, SIZES, VALUES, dates, labelWord } from "./searchWords";

export interface Item {
  text: string;
  label: ReactNode;
  hint?: string;
  /** A search word: it's followed by its value, not a space. */ more?: boolean;
}
interface Person {
  name: string;
  address: string;
}

/** The suggestions for the search word at the caret (see MailSearchInput.tsx), and where that word starts. */
export function useSuggestions(value: string, caret: number, enabled: boolean, accounts: string[], labels: string[]) {
  const { t } = useTranslation("mail");
  /** A hint for the list: its key in words, a size as the language writes it, else nothing. */
  const hint = (v: string, k: string) =>
    k ? t(k) : SIZES[v] ? formatNumber(SIZES[v][0], { style: "unit", unit: SIZES[v][1] }) : "";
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
    // (The lists come anew with each drawing of the bar: compared by what they hold. Word and op come from token.)
  }, [enabled, people, accounts.join("\n"), labels.join("\n"), token, value, t]); // eslint-disable-line react-hooks/exhaustive-deps
  return { items, word, token, start };
}
