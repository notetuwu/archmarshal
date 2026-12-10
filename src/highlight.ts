// The highlighter for code in answers: highlight.js's common languages (about 35), through lowlight. It's a part of
// the page of its own (CodeBlock.tsx loads it when the first code block is shown), bundled, nothing from elsewhere.
import { common, createLowlight } from "lowlight";

export const lowlight = createLowlight(common);
