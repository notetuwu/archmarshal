// What Drive's parts share (DriveView provides it): the drives, where you are and the way back, uploads, toasts.
// A leaf of its own, so every part reads it without importing DriveView itself.
import { createContext, useContext } from "react";
import type { DrivePlace, DriveState } from "../../shared/drive";

export interface Shared {
  state: DriveState;
  sel: DrivePlace;
  go: (p: DrivePlace) => void;
  up: () => void;
  back: () => void;
  fwd: () => void;
  canBack: boolean;
  canFwd: boolean;
  toast: (text: string, warn?: boolean) => void;
  uploadInto: (files: FileList | File[]) => Promise<void>;
  /** Counts up whenever files changed: what's shown reads again. */
  version: number;
  changed: () => void;
  refresh: () => void;
  openSettings: () => void;
  openSide: () => void;
  /** Drive is on screen: its keys work only then. */
  active: boolean;
  /** Files may be uploaded into the folder on screen: always the owner's; a guest's where their share allows it
   *  (the folder's listing says so, Files/). */
  canUpload: boolean;
  setCanUpload: (v: boolean) => void;
  /** What's on screen is somebody else's: this page is a guest's (guest.ts), or the drive is one shared with this
   *  person (DriveInfo.shared). What only an owner has leaves itself out. */
  theirs: boolean;
}
export const DriveCtx = createContext<Shared>(null!);
export const useDrive = () => useContext(DriveCtx);
