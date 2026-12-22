// The steps by which useCore (core.ts) puts code mode's place together: each hook gets the state and what the hooks
// called before it added. Types only.
import type { EditorCtx } from "../EditorGroups";
import type { CodeState } from "./state";
import type { WidthsPart } from "./useWidths";
import type { FoldersPart } from "./useFolders";
import type { FilesPart } from "./useFiles";
import type { SideTabsPart } from "./useSideTabs";
import type { PanelPartsPart } from "./usePanelParts";
import type { EditorsPart } from "./useEditors";
import type { LoadDocPart } from "./useLoadDoc";
import type { OpenFilePart } from "./useOpenFile";
import type { SavePart } from "./useSave";
import type { DiskPart } from "./useDisk";
import type { GitMarksPart } from "./useGitMarks";
import type { AutoSavePart } from "./useAutoSave";
import type { NavPart } from "./useNav";
import type { FollowPart } from "./useFollow";
import type { OpenersPart } from "./useOpeners";

export type Base = CodeState & FoldersPart & WidthsPart & FilesPart & SideTabsPart & PanelPartsPart;
export type WithEditors = Base & EditorsPart & LoadDocPart;
export type WithOpen = WithEditors & OpenFilePart;
export type WithSave = WithOpen & SavePart & DiskPart;
export type WithMarks = WithSave & GitMarksPart & AutoSavePart & NavPart;
export type WithFollow = WithMarks & FollowPart & OpenersPart;
export type WithCtx = WithFollow & { ctx: EditorCtx };
