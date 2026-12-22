// A list of the left bar with its heading: a click folds it (kept in this browser), and the "+" beside its name adds to
// it. A list with nothing in it is its heading alone, with the "+" in sight.
import { type ReactNode, useState } from "react";
import { Plus, type LucideIcon } from "lucide-react";
import { Chev, stored } from "./parts";

interface Props {
  /** What its fold is kept by. */
  id: string;
  icon: LucideIcon;
  name: string;
  add?: { title: string; run: () => void };
  empty?: boolean;
  /** The bar is folded to icons: the list shows whatever the heading says. */
  narrow?: boolean;
  children: ReactNode;
}

export function Group({ id, icon: Icon, name, add, empty, narrow, children }: Props) {
  const key = `side.closed.${id}`;
  const [open, setOpen] = useState(() => !stored(key, false));
  const toggle = () => {
    if (empty) return add?.run();
    setOpen(!open);
    try {
      localStorage.setItem(key, String(open));
    } catch {
      /* kept for this visit only */
    }
  };
  return (
    <>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={empty ? undefined : open}
        className={`nav group${empty ? " empty" : ""}`}
        title={empty ? add?.title : undefined}
        onClick={toggle}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
          e.preventDefault();
          toggle();
        }}
      >
        <Icon />
        <span>{name}</span>
        {!empty && <Chev open={open} />}
        <span className="grow" />
        {add && (
          <button
            type="button"
            className="icon-btn"
            title={add.title}
            onClick={(e) => {
              e.stopPropagation();
              add.run();
            }}
          >
            <Plus />
          </button>
        )}
      </div>
      {!empty && (open || narrow) && children}
    </>
  );
}
