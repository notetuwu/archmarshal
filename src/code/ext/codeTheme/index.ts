// The code's colours in the editor when a code theme is chosen (Settings → Code editor → Code colours): each piece
// of code gets the colour and style the theme's VS Code file gives it there, worked out from the syntax tree
// (scopes.ts) and the theme's rules (match.ts), and brackets are coloured by how deep they are,
// as VS Code does. With "Follow the app's theme" this does nothing and the app's own colours (the .tok-* rules)
// stay. The editor's background and the colours that go with it are codetheme.css's, switched on by a class here.
// Every editor follows a change at once, the open ones included.
// The parts: editor.ts colours the editor; store.ts keeps the choice and the person's own themes (own.ts, with
// own-kinds.ts and own-sample.ts), page.ts puts the chosen theme's colours on the page, looks.ts makes a class per
// look; match.ts and match-rules.ts read a theme as VS Code does, scopes.ts names each piece of code as VS Code would;
// data.ts holds the themes' colours (fetched when first needed), list.ts their names, sample.ts Settings' sample.
// This index is the editor's side: what Settings and the page use without the editor comes from store.ts and own.ts.
export { codeTheme } from "./editor";
