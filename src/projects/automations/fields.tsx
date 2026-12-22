// The form's own fields: a picker of one thing out of a few (the kit's menu, over the dialog), and a path, typed or
// picked with the folder browser.
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, FolderOpen } from "lucide-react";
import { FolderPicker } from "../../code/FolderPicker";

/** A button that says what's picked and opens a `.menu` of the rest. (A popover: the dialog would cut it off.) */
export function PickMenu<T extends string>({
  value,
  items,
  label,
  onChange,
}: {
  value: T;
  items: { id: T; name: string }[];
  label: string;
  onChange: (id: T) => void;
}) {
  const btn = useRef<HTMLButtonElement>(null),
    menu = useRef<HTMLDivElement>(null),
    was = useRef(false);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const m = menu.current,
      b = btn.current?.getBoundingClientRect();
    if (!open || !m || !b) return;
    m.showPopover();
    const up = b.bottom + m.offsetHeight + 8 > window.innerHeight && b.top > m.offsetHeight + 8;
    m.style.left = `${b.left}px`;
    m.style.top = `${up ? b.top - m.offsetHeight - 4 : b.bottom + 4}px`;
    m.querySelector<HTMLElement>(".menu-item.on")?.focus();
  }, [open]);
  const choose = (id: T) => {
    onChange(id);
    setOpen(false);
    btn.current?.focus();
  };
  return (
    <>
      <button
        type="button"
        ref={btn}
        className="btn pj-auto-pick"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        // (The press itself closes an open popover: the click after it mustn't open it again.)
        onPointerDown={() => (was.current = open)}
        onClick={() => {
          if (!was.current) setOpen(true);
          was.current = false;
        }}
      >
        <span>{items.find((x) => x.id === value)?.name}</span>
        <ChevronDown />
      </button>
      {open && (
        <div
          ref={menu}
          popover="auto"
          className="menu pj-auto-menu"
          role="listbox"
          aria-label={label}
          onToggle={(e) => {
            if (e.newState === "closed") setOpen(false);
          }}
          onKeyDown={(e) => {
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            e.preventDefault();
            const all = [...e.currentTarget.querySelectorAll<HTMLElement>(".menu-item")],
              at = all.indexOf(document.activeElement as HTMLElement);
            all[(at + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
          }}
        >
          {items.map((x) => (
            <button
              key={x.id}
              type="button"
              role="option"
              aria-selected={x.id === value}
              className={`menu-item${x.id === value ? " on" : ""}`}
              onClick={() => choose(x.id)}
            >
              <span className="grow">{x.name}</span>
              {x.id === value ? <Check className="tick" /> : <span className="tick" />}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** A picked folder as it's written: inside the project from its folder on, else whole. */
export function fromProject(picked: string, folder: string) {
  const plain = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
  const [p, f] = [plain(picked), plain(folder)];
  return p.toLowerCase().startsWith(`${f.toLowerCase()}/`) ? p.slice(f.length + 1) : picked;
}

/** A path, typed or picked. `add`: what comes after a folder that's picked (a zip file's name). */
export function PathField({
  label,
  value,
  placeholder,
  folder,
  add = "",
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  folder: string;
  add?: string;
  onChange: (path: string) => void;
}) {
  const { t } = useTranslation("projects");
  const [picking, setPicking] = useState(false);
  return (
    <div className="pj-auto-path">
      <label className="field">
        <span>{label}</span>
        <input
          className="pj-auto-code"
          value={value}
          placeholder={placeholder}
          spellCheck={false}
          maxLength={500}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      <button
        type="button"
        className="icon-btn"
        title={t("automations.form.pickFolder")}
        onClick={() => setPicking(true)}
      >
        <FolderOpen />
      </button>
      {picking && (
        <FolderPicker
          start={folder}
          recent={[]}
          words={t("automations.form.choose")}
          onPick={(path) => {
            setPicking(false);
            const p = fromProject(path, folder);
            onChange(add ? `${p.replace(/[\\/]+$/, "")}${p.includes("\\") ? "\\" : "/"}${add}` : p);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}
