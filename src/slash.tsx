// Commands in the message box, as Claude Code has them: "/" at the start of a message lists them, typing narrows the
// list, Enter or Tab takes one. The box's "/" button opens the same list, beside a message begun too. The chat's own (/compact, /context, /clear, /model, /usage…) are done here; in code
// mode the harness's own (/init, /code-review, a skill or command of the person's or the folder's) are listed after
// them and sent to it as the message.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { harnessCommands, type HarnessCommand, type SlashCommand } from "./slashCommands";

export type { SlashCommand } from "./slashCommands";

const NAME = /^\/([\w:.-]*)$/,
  WHOLE = /^\/([\w:.-]+)(?:\s+([\s\S]*))?$/;

interface Args {
  text: string;
  setText: (t: string) => void;
  /** The chat's own commands. */
  own: SlashCommand[];
  /** Code mode: the folder and the model, for the harness's commands ("" when Code is off). */
  folder: string;
  model: string;
  /** Sends a message as it is (a command of the harness's taken from the list). */
  onSend: (text: string) => void;
}

export function useSlash({ text, setText, own, folder, model, onSend }: Args) {
  const { t } = useTranslation("chat");
  /** Opened with the button while something else is written: the whole list, until that changes. */
  const [asked, setAsked] = useState(false);
  const typed = asked ? "" : NAME.exec(text)?.[1];
  const [theirs, setTheirs] = useState<HarnessCommand[]>([]);
  const [at, setAt] = useState(0);
  /** Closed with Escape: stays closed until the text is no longer this. */
  const [closed, setClosed] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const slashed = asked || text.startsWith("/");
  // (Asked only once somebody types a "/": the harness is started to say what it has.)
  useEffect(() => {
    if (!slashed || !folder || !model) {
      if (!folder) setTheirs([]);
      return;
    }
    let mine = true;
    harnessCommands(folder, model).then((c) => {
      if (mine) setTheirs(c);
    });
    return () => {
      mine = false;
    };
  }, [slashed, folder, model]);

  const all = useMemo<SlashCommand[]>(() => {
    const names = new Set(own.flatMap((c) => [c.name, ...(c.also || [])]));
    return [
      ...own,
      ...theirs
        .filter((c) => !names.has(c.name))
        .map((c): SlashCommand => ({
          name: c.name,
          about: c.about,
          hint: c.hint,
          group: c.own ? t("slash.yours") : "Claude Code",
        })),
    ];
  }, [own, theirs, t]);
  const found = useMemo(() => {
    if (typed === undefined) return [];
    const q = typed.toLowerCase(),
      names = (c: SlashCommand) => [c.name, ...(c.also || [])].map((n) => n.toLowerCase());
    const starts = all.filter((c) => names(c).some((n) => n.startsWith(q)));
    return [
      ...starts,
      ...all.filter(
        (c) =>
          !starts.includes(c) &&
          (names(c).some((n) => n.includes(q)) || (q.length > 2 && c.about.toLowerCase().includes(q))),
      ),
    ];
  }, [all, typed]);
  const open = typed !== undefined && closed !== text && found.length > 0;
  useEffect(() => setAt(0), [typed]);
  useEffect(() => setAsked(false), [text]);
  useEffect(() => {
    if (!asked) return;
    const away = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.(".cp-box")) setAsked(false);
    };
    addEventListener("pointerdown", away);
    return () => removeEventListener("pointerdown", away);
  }, [asked]);
  useEffect(() => {
    if (open) list.current?.querySelector(".menu-item.at")?.scrollIntoView({ block: "nearest" });
  }, [open, at]);

  const take = (c: SlashCommand) => {
    // (What's written stays: the chat's own is done beside it, the harness's gets it as what it's about.)
    if (asked) {
      setAsked(false);
      return c.run ? c.run("") : setText(`/${c.name} ${text.trim()}`);
    }
    if (c.hint) return setText(`/${c.name} `);
    setText("");
    if (c.run) c.run("");
    else onSend(`/${c.name}`);
  };

  let group = "";
  const menu: ReactNode = open && (
    <div className="menu-wrap slash-wrap">
      <div className="menu up slash-menu" role="listbox" aria-label={t("slash.aria")}>
        <div className="menu-list" ref={list}>
          {found.map((c, i) => {
            const head = c.group !== group ? (group = c.group) : "";
            return (
              <div key={c.name} className="slash-entry">
                {head && (
                  <div className="menu-head">
                    <span>{head}</span>
                    {i === 0 && <small>{t("slash.keys")}</small>}
                  </div>
                )}
                <button
                  type="button"
                  role="option"
                  aria-selected={i === at}
                  className={`menu-item${i === at ? " at" : ""}`}
                  onMouseMove={() => setAt(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => take(c)}
                >
                  <span className="slash-name">
                    /{c.name}
                    {c.hint && <small> {c.hint}</small>}
                  </span>
                  <span className="grow slash-about">{c.about}</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  return {
    menu,
    open,
    /** The button: opens the list, or closes it. */
    toggle: () => {
      if (asked) setAsked(false);
      else if (open) text === "/" ? setText("") : setClosed(text);
      else if (text.trim() && !NAME.test(text)) setAsked(true);
      else {
        setClosed("");
        if (!text.trim()) setText("/");
      }
    },
    /** The message box's keys while the list is open. True: taken. */
    keys: (e: ReactKeyboardEvent): boolean => {
      if (!open || e.nativeEvent.isComposing) return false;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setAt((n) => (n + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
        return true;
      }
      if ((e.key === "Enter" && !e.shiftKey) || (e.key === "Tab" && !e.shiftKey)) {
        e.preventDefault();
        take(found[Math.min(at, found.length - 1)]);
        return true;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (asked) setAsked(false);
        else setClosed(text);
        return true;
      }
      return false;
    },
    /** What's being sent is one of the chat's own commands: done here. True: nothing is sent. */
    done: (what: string): boolean => {
      const m = WHOLE.exec(what.trim());
      const c = m && own.find((x) => x.name === m[1].toLowerCase() || x.also?.includes(m[1].toLowerCase()));
      if (!m || !c?.run) return false;
      setText("");
      c.run((m[2] || "").trim());
      return true;
    },
    /** What's being sent is a command for the harness (code mode): it goes as it is, with nothing added to it. */
    forHarness: (what: string): boolean => !!folder && WHOLE.test(what.trim()) && !/^\/[\w.-]+\//.test(what.trim()),
  };
}
