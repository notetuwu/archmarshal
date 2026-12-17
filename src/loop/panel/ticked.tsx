// A model's sentence with its `names in backticks` as code (the loop's list, questions and assumptions).
import type { ReactNode } from "react";

/** A model's sentence with its `names in backticks` as code. */
export const ticked = (text: string): ReactNode =>
  text.split("`").map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));
