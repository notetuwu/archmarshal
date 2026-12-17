// The harness's to-do list, as a step shows it.
import { Check, LoaderCircle } from "lucide-react";
import type { CodeStep } from "../../../shared/code";

/** The harness's to-do list: done ones ticked, the one it's on pointed out. `live`: it's being worked on right now. */
export function StepsChecklist({ todos, live }: { todos: NonNullable<CodeStep["todos"]>; live?: boolean }) {
  return (
    <ul className="steps-todo">
      {todos.map((x, i) => (
        <li key={i} className={x.status}>
          <span className="steps-tick">
            {x.status === "completed" ? (
              <Check />
            ) : x.status === "in_progress" && live ? (
              <LoaderCircle className="spin" />
            ) : null}
          </span>
          <span>{x.text}</span>
        </li>
      ))}
    </ul>
  );
}
