// The server's moving and copying (server/code/move/): its calls, and which names are taken in a folder.
import i18n from "i18next";

export const moveApi = async <T>(what: string, body: unknown): Promise<T> => {
  const res = await fetch(`/api/code/x/move/${what}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok)
    throw new Error(
      data?.error ||
        (res.status === 413 ? i18n.t("code:fileTree.drop.tooBigServer") : `${res.status} ${res.statusText}`),
    );
  return data as T;
};
export const takenIn = (root: string, dir: string, names: string[]) =>
  moveApi<{ taken: { name: string; free: string }[] }>("check", { root, dir, names }).then((r) => r.taken);
