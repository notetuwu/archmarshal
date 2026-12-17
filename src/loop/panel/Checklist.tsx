// A loop's checklist: what "done" means, each item with its state, and a field to add one (LoopPanel.tsx).
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import type { LoopItem, LoopState } from "../../../shared/loop";
import { metOf } from "../words";
import { Item } from "./Item";

/** What "done" means: every item with its state, and the person's hand in it. */
export function Checklist({
  l,
  onChange,
  onAdd,
}: {
  l: LoopState;
  onChange: (id: string, to: Partial<LoopItem>) => void;
  onAdd: (text: string) => void;
}) {
  const { t: tr } = useTranslation("projects");
  const [adding, setAdding] = useState(false),
    [text, setText] = useState("");
  const met = metOf(l);
  const add = () => {
    const t = text.replace(/\s+/g, " ").trim().slice(0, 300);
    if (t) onAdd(t);
    setText("");
  };
  return (
    <section className="loop-sec">
      <h4>
        {tr("loopPanel.doneWhen")}{" "}
        {met.of > 0 && <span>{tr("loopPanel.metCount", { done: met.done, of: met.of })}</span>}
        <button type="button" className="icon-btn" title={tr("loopPanel.addTip")} onClick={() => setAdding(true)}>
          <Plus />
        </button>
      </h4>
      {!l.items.length && !adding && (
        <p className="loop-none">{l.status === "planning" ? tr("loopPanel.writingList") : tr("loopPanel.noItems")}</p>
      )}
      <ul className="loop-items">
        {l.items.map((it) => (
          <Item key={it.id} it={it} onChange={(to) => onChange(it.id, to)} />
        ))}
        {adding && (
          <li className="loop-item adding">
            <span className="loop-tick" aria-hidden="true" />
            <input
              className="pj-rename loop-field"
              autoFocus
              value={text}
              maxLength={300}
              placeholder={tr("loopPanel.newItem")}
              aria-label={tr("loopPanel.newItem")}
              onChange={(e) => setText(e.target.value)}
              onBlur={() => {
                add();
                setAdding(false);
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") {
                  e.preventDefault();
                  add();
                } else if (e.key === "Escape") {
                  setText("");
                  setAdding(false);
                }
              }}
            />
          </li>
        )}
      </ul>
    </section>
  );
}
