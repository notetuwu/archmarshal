// The big views the frame shows, in one place. The chat is there from the start; the others are loaded the first
// time they're shown (React.lazy), so the page starts with less to fetch. Each is drawn inside a <Suspense>.
import { lazy } from "react";

export { ChatView } from "../ChatView";
export const loadProjectView = () => import("../projects/ProjectView");
export const ProjectView = lazy(() => loadProjectView().then((m) => ({ default: m.ProjectView })));
export const MailView = lazy(() => import("../mail").then((m) => ({ default: m.MailView })));
export const DriveView = lazy(() => import("../drive/DriveView").then((m) => ({ default: m.DriveView })));
export const SearchView = lazy(() => import("../SearchView").then((m) => ({ default: m.SearchView })));
export const Settings = lazy(() => import("../Settings").then((m) => ({ default: m.Settings })));
export const Games = lazy(() => import("../Games").then((m) => ({ default: m.Games })));
