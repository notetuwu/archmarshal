// A picture big, over everything — the trip planner's photo viewer: a big picture, a strip of the others along the
// bottom, arrow keys, swipe, scroll to zoom (towards the pointer), drag to move when zoomed, double-click to zoom in
// or back out; Escape or a click beside it closes. Any picture shown small — a step's screenshot, one attached to the
// message box, one in a message sent — clicks to open it here, with the pictures around it to click through.
// store.ts (the set shown, kept once), PictureViewer.tsx (the dialog), usePanZoom.ts (zoom, pan and swipe).
export { closePictures, openPictures, openShotGallery } from "./store";
export type { Pic } from "./store";
export { PictureViewer } from "./PictureViewer";
