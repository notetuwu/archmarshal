// A project's page (ProjectView.tsx): its head (PageHead.tsx, with ChatSwitch.tsx and HeadMenu.tsx), the folder and
// files at the left and the project's chats at the right, tiled, each tab's chat in an element of its own
// (ChatHost.tsx); a chat in a separate copy says so above it (Apart.tsx, Changes.tsx). Its state is put together in
// usePage.ts from the use*.ts files: the tiles and tabs (useTiles), what's in sight (useSight), the files opened last
// (useRecentFiles), what's in front for the model (useFront), the project as the server keeps it (useDetail).
export { ProjectView } from "./ProjectView";
