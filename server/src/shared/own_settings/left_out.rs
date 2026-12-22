// Entries of Settings' search that are neither in SETTINGS nor NEVER (checked by the tests).
use super::types::LeftOut;

/// Entries of Settings' search that are neither here nor NEVER, with why.
pub(super) const LEFT_OUT: &[LeftOut] = &[
    LeftOut {
        index: "Usage and limits",
        place: "Usage and limits",
        why: "only shows how much is left; nothing to set but the Gemini project (an account's, NEVER)",
    },
    LeftOut {
        index: "Map data",
        place: "Map data",
        why: "downloads of hundreds of GB to a folder the person picks, started on its page",
    },
    LeftOut {
        index: "SearXNG",
        place: "Web search",
        why: "web search is a group of its own (apps, terminals and web search)",
    },
    LeftOut {
        index: "Apps the chat can use",
        place: "Apps",
        why: "the apps are a group of their own; what each may have is NEVER",
    },
    LeftOut { index: "Add or install an app", place: "Apps", why: "the apps are a group of their own" },
    LeftOut {
        index: "Game mode",
        place: "Local models → Game mode",
        why: "which programs count as games is a list edited in place, and it decides what may take the graphics card",
    },
    LeftOut {
        index: "Snippets",
        place: "Code editor → Snippets",
        why: "the person's own snippets and packs are lists edited in place, not settings",
    },
    LeftOut {
        index: "Keyboard shortcuts",
        place: "Keyboard shortcuts",
        why: "the keys are the person's to change; the commands and their keys live only in the page",
    },
    LeftOut {
        index: "Claude Code",
        place: "Online models",
        why: "its context size is a setting of its own; its sign-in is NEVER",
    },
    LeftOut {
        index: "Use AI",
        place: "Features",
        why: "it would switch off the chat that's asked; the person's own to decide",
    },
    LeftOut {
        index: "What the side bar shows",
        place: "Features",
        why: "a list of parts ticked in place, not one value",
    },
];
