// What Drive's viewer is given to show: one of the folder's files it can draw.
export interface ViewItem {
  path: string;
  name: string;
  kind: "image" | "video" | "pdf" | "text";
}
