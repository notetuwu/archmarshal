// The ready-made themes, and the default one.
import { DEFAULT_LAYOUT } from "./layout";
import { DEFAULT_WALLPAPER, type FontKey, type Theme } from "./types";
const base = {
  font: "inter" as FontKey,
  fontSize: 14,
  radius: 8,
  density: "cozy" as const,
  brand: "Archmarshal",
  tagline: "Your apps, under one command.",
};

/** The first two are the trip planner's own dark and light colours. A preset carries no wallpaper or layout of its own: the
 *  picture behind the portal is the person's, and stays when the preset changes. */
export const PRESETS: Record<
  string,
  { name: string; theme: Omit<Theme, "brand" | "tagline" | "preset" | "wallpaper" | "layout"> }
> = {
  "planner-dark": {
    name: "Planner dark",
    theme: {
      ...base,
      scheme: "dark",
      colors: {
        bg: "#121212",
        sidebar: "#0c0c0d",
        panel: "#1b1b1c",
        field: "#232325",
        ink: "#ececea",
        muted: "#a09d98",
        line: "#2e2e30",
        accent: "#ff5c74",
        accentInk: "#1b0a0d",
        ok: "#6cc890",
        warn: "#e6a640",
      },
    },
  },
  "planner-light": {
    name: "Planner light",
    theme: {
      ...base,
      scheme: "light",
      colors: {
        bg: "#f4f4f2",
        sidebar: "#ebeae6",
        panel: "#ffffff",
        field: "#fafaf9",
        ink: "#1c1b1a",
        muted: "#6b6864",
        line: "#e3e1dd",
        accent: "#c8102e",
        accentInk: "#ffffff",
        ok: "#217a49",
        warn: "#b26a00",
      },
    },
  },
  voyage: {
    name: "Voyage",
    theme: {
      ...base,
      font: "mono",
      fontSize: 13,
      radius: 10,
      scheme: "dark",
      colors: {
        bg: "#262b36",
        sidebar: "#0d0d0f",
        panel: "#1c2029",
        field: "#11141a",
        ink: "#d7e3f4",
        muted: "#7d8ba1",
        line: "#353c4a",
        accent: "#f07c8a",
        accentInk: "#1d0b0e",
        ok: "#63d08a",
        warn: "#e8b45a",
      },
    },
  },
  fjord: {
    name: "Fjord",
    theme: {
      ...base,
      radius: 6,
      scheme: "dark",
      colors: {
        bg: "#2e3440",
        sidebar: "#272c36",
        panel: "#3b4252",
        field: "#343b49",
        ink: "#eceff4",
        muted: "#a3adbf",
        line: "#4c566a",
        accent: "#88c0d0",
        accentInk: "#1f2a30",
        ok: "#a3be8c",
        warn: "#ebcb8b",
      },
    },
  },
  terminal: {
    name: "Terminal",
    theme: {
      ...base,
      font: "mono",
      fontSize: 13,
      radius: 2,
      density: "compact",
      scheme: "dark",
      colors: {
        bg: "#050805",
        sidebar: "#020402",
        panel: "#0b120b",
        field: "#0f190f",
        ink: "#b8f5b0",
        muted: "#5f9a5a",
        line: "#1c331b",
        accent: "#39ff6a",
        accentInk: "#021005",
        ok: "#39ff6a",
        warn: "#ffd75e",
      },
    },
  },
  paper: {
    name: "Paper",
    theme: {
      ...base,
      font: "serif",
      fontSize: 15,
      radius: 4,
      density: "roomy",
      scheme: "light",
      colors: {
        bg: "#f6f1e7",
        sidebar: "#ece5d6",
        panel: "#fffdf8",
        field: "#fbf7ee",
        ink: "#2b2620",
        muted: "#7a7064",
        line: "#ddd3c0",
        accent: "#8a4b2a",
        accentInk: "#fff8ee",
        ok: "#4f7a3a",
        warn: "#a86a12",
      },
    },
  },
  dusk: {
    name: "Dusk",
    theme: {
      ...base,
      font: "rounded",
      radius: 14,
      scheme: "dark",
      colors: {
        bg: "#1a1625",
        sidebar: "#130f1c",
        panel: "#231d33",
        field: "#2b2440",
        ink: "#ece6ff",
        muted: "#a99fc4",
        line: "#3a3154",
        accent: "#b794ff",
        accentInk: "#170f2b",
        ok: "#7fd6a8",
        warn: "#f0b86a",
      },
    },
  },
};

export const DEFAULT_THEME: Theme = {
  ...PRESETS["planner-dark"].theme,
  preset: "planner-dark",
  brand: base.brand,
  tagline: base.tagline,
  wallpaper: DEFAULT_WALLPAPER,
  layout: DEFAULT_LAYOUT,
};
