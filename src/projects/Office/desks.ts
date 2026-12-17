// Who sat at which desk of which room, kept in the browser per project, so a reload seats everyone as before.
export const deskKey = (project: string) => `office-desks:${project}`;
export function keptDesks(project: string): Map<string, string[]> {
  try {
    const v = JSON.parse(localStorage.getItem(deskKey(project)) || "{}");
    return new Map(Object.entries(v).filter((e): e is [string, string[]] => Array.isArray(e[1])));
  } catch {
    return new Map();
  }
}
