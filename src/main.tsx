import { createRoot } from "react-dom/client";
import "leaflet/dist/leaflet.css";
import "./styles.css";
import { App } from "./App";
import { startTooltips } from "./tooltip";

// Every tooltip is Archmarshal's own box, not the browser's (tooltip.ts).
startTooltips();

createRoot(document.getElementById("root")!).render(<App />);
