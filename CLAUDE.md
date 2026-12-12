# Archmarshal

Before adding or changing anything the person sees (a view, a page, a component, an app's page), read [docs/ui.md](docs/ui.md) and follow it. Use the parts and class names that exist; don't make a new layout or a new chat box.

What Archmarshal shares with its apps is in `kit/kit.css`; what only it has is in `src/styles.css`. Apps carry a copy of the kit as `src/kit.css` (on this computer: `../finance module` and `../quartermaster`). After changing `kit/kit.css`, copy it over those copies, unchanged, and rebuild the apps.

To check a change you can see: build (`npx vite build`), start a copy of your own with a throwaway data folder on a free port (`PORTAL_DATA=<temp folder> PORT=<free port> npx tsx server/main.ts --prod`, never the person's own `data/`), open it with browser_open, click to the place, and look with browser_screenshot. For an exact colour, style, blur or what covers what, ask browser_inspect (`{"selector": "dialog.settings"}`, `{"x": 640, "y": 400}`); don't write scripts that read a picture's pixels. If browser_open says the browser can't be started, believe it: don't call it again, end browsers or delete their folders; check another way (curl, the build) and say so. Stop that copy when done.

An app made for Archmarshal follows the same guide and speaks the protocol in [docs/apps.md](docs/apps.md).
