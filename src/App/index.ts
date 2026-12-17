// The frame around everything (App.tsx): the left bar, the page beside it with every view, the terminal drawer, and
// what every view shares. Its state is in the use*.ts hooks put together by useFrame.ts; the big views it shows are
// in views.ts (all but the chat loaded when first shown); the parts of the page are the components beside them.
export { App } from "./App";
export type { View } from "./types";
