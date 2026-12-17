import { createRoot } from "react-dom/client";
import "leaflet/dist/leaflet.css";
import "./styles.css";
import { App } from "./App";
import { startI18n } from "./i18n";
import { startLinks } from "./links";
import { startTooltips } from "./tooltip";

// Every tooltip is Archmarshal's own box, not the browser's (tooltip.ts).
startTooltips();
// In the installed app's window, links to other sites open in the default browser (links.ts).
startLinks();

// The language first (src/i18n: English is in the page, another language's files are fetched now), so the first
// render is already in it. Should that fail, the page shows in English rather than not at all.
startI18n()
  .catch((e) => console.error("[i18n]", e))
  .finally(() => createRoot(document.getElementById("root")!).render(<App />));
