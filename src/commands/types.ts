// The shape of a command: where its keys work, its name and group, its default keys.
/** Where a command's keys work. "global": anywhere on the page; "code": while a code view is shown; "editor": while
 *  the keyboard is in a file's text (the palette runs it on the file last typed in). */
export type When = "global" | "code" | "editor";
export interface CommandDef {
  id: string;
  title: string;
  category: string;
  when: When;
  /** Its keys unless the person changed them: "Ctrl+Shift+P"; two steps one after the other: "Ctrl+K Ctrl+S". */
  keys?: string[];
  /** Its keys also work in a terminal (a terminal takes all other keys for itself). */
  terminal?: boolean;
  /** Other words the palette finds it by (what other editors call it). */
  also?: string;
}

/** A command as written below: its name and group as keys of the `common` texts (whole keys, so the check script
 *  sees them), turned into `title` and `category` in the language shown each time they're read. */
export type CommandRaw = Omit<CommandDef, "title" | "category"> & { titleKey: string; categoryKey: string };
