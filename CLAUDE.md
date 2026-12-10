# Archmarshal

Before adding or changing anything the person sees (a view, a page, a component, an app's page), read [docs/ui.md](docs/ui.md) and follow it. Use the parts and class names that exist; don't make a new layout or a new chat box.

What Archmarshal shares with its apps is in `kit/kit.css`; what only it has is in `src/styles.css`. Apps carry a copy of the kit as `src/kit.css` (on this computer: `../finance module` and `../quartermaster`). After changing `kit/kit.css`, copy it over those copies, unchanged, and rebuild the apps.

An app made for Archmarshal follows the same guide and speaks the protocol in [docs/apps.md](docs/apps.md).
