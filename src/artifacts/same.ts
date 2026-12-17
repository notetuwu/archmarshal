// Whether the chat's project read again is the same as before (project.ts reads it anew for every word of an answer):
// then the one before is kept, so the answers that show its files aren't drawn again for nothing.
import type { EditDone, Project, ProjectFile } from "./host";

const sameFile = (a: ProjectFile, b: ProjectFile) =>
  a === b || (a.id === b.id && a.name === b.name && a.lang === b.lang && a.text === b.text && a.writing === b.writing);
const sameEdit = (a: EditDone, b: EditDone) =>
  a.part === b.part &&
  a.text === b.text &&
  a.id === b.id &&
  a.total === b.total &&
  a.failed === b.failed &&
  a.writing === b.writing &&
  a.marks.length === b.marks.length &&
  a.marks.every((m, i) => m[0] === b.marks[i][0] && m[1] === b.marks[i][1]);
const sameList = <T>(a: T[], b: T[], same: (x: T, y: T) => boolean) =>
  a.length === b.length && a.every((x, i) => same(x, b[i]));

export function sameProject(a: Project, b: Project) {
  return (
    sameList(a.files, b.files, sameFile) &&
    sameList(a.edits, b.edits, sameEdit) &&
    sameList(a.named, b.named, (x, y) => x === y)
  );
}
