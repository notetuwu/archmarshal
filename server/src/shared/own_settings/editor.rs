// The settings of the code editor and language servers a chat may read and change.
use super::types::*;

pub(super) fn editor() -> Vec<SettingDef> {
    vec![
        SettingDef {
            id: "editor.save",
            title: "When files are saved",
            place: "Code editor → Saving",
            index: "Saving files by themselves",
            at: SettingWhere::Browser,
            kind: SettingKind::Choice,
            choices: words(&[
                ("off", "By hand"),
                ("delay", "After a pause"),
                ("leave", "When I leave the file"),
            ]),
            risk: Risk::Archmarshal,
            about: "When the code editor writes a file's changes to disk.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "editor.saveDelay",
            title: "Save after a pause of",
            place: "Code editor → Saving",
            index: "Saving files by themselves",
            at: SettingWhere::Browser,
            kind: SettingKind::Number,
            min: Some(0.2),
            max: Some(60.0),
            unit: Some("seconds"),
            risk: Risk::Archmarshal,
            about: "With \"After a pause\": how long after the last key a file is saved.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "editor.formatOnSave",
            title: "Format a file when it's saved",
            place: "Code editor → Saving",
            index: "Saving files by themselves",
            at: SettingWhere::Browser,
            kind: SettingKind::Bool,
            risk: Risk::Archmarshal,
            about: "Each save formats the file first (Prettier, or the language server).".into(),
            ..Default::default()
        },
        SettingDef {
            id: "editor.breadcrumbs",
            title: "Show the breadcrumbs above the text",
            place: "Code editor → Breadcrumbs",
            index: "Breadcrumbs",
            at: SettingWhere::Browser,
            kind: SettingKind::Bool,
            risk: Risk::Archmarshal,
            about: "The folders, the file and the names the cursor is inside, above a file's text.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "editor.codeTheme",
            title: "Code colours",
            place: "Code editor → Code colours",
            index: "Code colours",
            at: SettingWhere::Browser,
            kind: SettingKind::Choice,
            choices: words(&[
                ("", "The app's own theme"),
                ("one-dark", "Atom One Dark"),
                ("one-light", "One Light"),
                ("github-dark", "GitHub Dark"),
                ("github-light", "GitHub Light"),
                ("dracula", "Dracula"),
                ("monokai", "Monokai"),
                ("nord", "Nord"),
                ("solarized-dark", "Solarized Dark"),
                ("solarized-light", "Solarized Light"),
                ("tokyo-night", "Tokyo Night"),
                ("catppuccin-mocha", "Catppuccin Mocha"),
                ("dark-plus", "VS Code Dark+"),
                ("light-plus", "VS Code Light+"),
            ]),
            risk: Risk::Archmarshal,
            about: "Which theme colours the code in the editor and in the chat's code blocks.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "editor.codeThemeBackground",
            title: "The theme's background comes with it",
            place: "Code editor → Code colours",
            index: "Code colours",
            at: SettingWhere::Browser,
            kind: SettingKind::Bool,
            risk: Risk::Archmarshal,
            about: "On: the code theme's background and the editor's other colours come with it; off: only the code's colours change.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "editor.suggest",
            title: "Suggestions from a model as you type",
            place: "Code editor → Suggestions as you type",
            index: "Suggestions from a model as you type",
            at: SettingWhere::Route,
            kind: SettingKind::Bool,
            risk: Risk::Archmarshal,
            about: "Suggestions come by themselves a moment after typing stops in the code editor.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "editor.suggestModel",
            title: "The model that suggests",
            place: "Code editor → Suggestions as you type",
            index: "Suggestions from a model as you type",
            at: SettingWhere::Route,
            kind: SettingKind::Model,
            risk: Risk::Archmarshal,
            about: "The model asked for suggestions as you type (the file around the cursor goes to it).".into(),
            ..Default::default()
        },
        SettingDef {
            id: "editor.suggestDelay",
            title: "Suggest after a pause of",
            place: "Code editor → Suggestions as you type",
            index: "Suggestions from a model as you type",
            at: SettingWhere::Route,
            kind: SettingKind::Number,
            min: Some(100.0),
            max: Some(3000.0),
            unit: Some("milliseconds"),
            risk: Risk::Archmarshal,
            about: "How long after the last key a suggestion is asked for.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "editor.suggestSize",
            title: "How much a suggestion may be",
            place: "Code editor → Suggestions as you type",
            index: "Suggestions from a model as you type",
            at: SettingWhere::Route,
            kind: SettingKind::Choice,
            choices: words(&[
                ("line", "The rest of the line"),
                ("lines", "A few lines"),
                ("block", "A whole block"),
            ]),
            risk: Risk::Archmarshal,
            about: "How long a suggestion may be.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "editor.suggestWake",
            title: "A suggestion may start the model",
            place: "Code editor → Suggestions as you type",
            index: "Suggestions from a model as you type",
            at: SettingWhere::Route,
            kind: SettingKind::Bool,
            risk: Risk::Archmarshal,
            about: "On: a suggestion may start (load) the model when it isn't running; off: none comes until it is.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "editor.blame",
            title: "Show who last changed the cursor's line (blame)",
            place: "Code editor → Source control",
            index: "Blame and reviewing changes",
            at: SettingWhere::Browser,
            kind: SettingKind::Bool,
            risk: Risk::Archmarshal,
            about: "A quiet note after the cursor's line: who changed it last, when, and the commit.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "editor.reviewModel",
            title: "Review changes with",
            place: "Code editor → Source control",
            index: "Blame and reviewing changes",
            at: SettingWhere::Browser,
            kind: SettingKind::Model,
            risk: Risk::Archmarshal,
            about: "The model that reviews the changes before a commit (none: the one a new chat starts with). The diff goes to it.".into(),
            ..Default::default()
        },
        SettingDef {
            id: "lsp",
            title: "Language servers",
            place: "Language servers",
            index: "Language servers",
            at: SettingWhere::Route,
            kind: SettingKind::Installed,
            risk: Risk::Computer,
            about: "What makes the code editor understand a kind of file. Those Archmarshal downloads are installed with npm into its data folder; others are programs of the person's own.".into(),
            item: Some("the language server's id (from settings_read)"),
            ..Default::default()
        },
    ]
}
