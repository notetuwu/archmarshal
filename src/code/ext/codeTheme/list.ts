// The code themes that come with the app, in the order Settings shows them, and what the person chose. No colours
// here (those are data.ts, fetched when first needed), so the list needs no fetch.

export interface CodeThemeChoice {
  /** The theme's id in data.ts; "" follows the app's own theme. */
  id: string;
  /** The theme's background and the editor's other colours come with it (else only the code's colours change). */
  surface: boolean;
}
/** The themes offered, in the order Settings shows them (their names here, so the list needs no fetch). */
export const CODE_THEMES: { id: string; name: string; kind: "dark" | "light" }[] = [
  { id: "one-dark", name: "Atom One Dark", kind: "dark" },
  { id: "one-light", name: "One Light", kind: "light" },
  { id: "github-dark", name: "GitHub Dark", kind: "dark" },
  { id: "github-light", name: "GitHub Light", kind: "light" },
  { id: "dracula", name: "Dracula", kind: "dark" },
  { id: "monokai", name: "Monokai", kind: "dark" },
  { id: "nord", name: "Nord", kind: "dark" },
  { id: "solarized-dark", name: "Solarized Dark", kind: "dark" },
  { id: "solarized-light", name: "Solarized Light", kind: "light" },
  { id: "tokyo-night", name: "Tokyo Night", kind: "dark" },
  { id: "catppuccin-mocha", name: "Catppuccin Mocha", kind: "dark" },
  { id: "dark-plus", name: "VS Code Dark+", kind: "dark" },
  { id: "light-plus", name: "VS Code Light+", kind: "light" },
];
