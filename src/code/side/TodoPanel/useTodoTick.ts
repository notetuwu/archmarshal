// Ticking a box of the To-dos tab: in the editor when the file is open there, else in the file on disk (shown as
// done at once, put back when the server says no).
import { useCallback, useRef, type Dispatch, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { post } from "../../../api";
import { baseName } from "../../files";
import type { SideProps } from "../types";
import type { Disk, Item } from "./todo-types";

export function useTodoTick({
  editors,
  say,
  look,
  scan,
  where,
  setDisk,
}: Pick<SideProps, "editors" | "say"> & {
  look: () => void;
  scan: () => Promise<void>;
  where: (path: string) => { root: string; rel: string } | null;
  setDisk: Dispatch<SetStateAction<Disk | null>>;
}) {
  const { t } = useTranslation("codeTools");
  const now = useRef({ editors, say });
  now.current = { editors, say };
  /** Ticks or unticks a box: in the editor when the file is open there, else in the file on disk. */
  return useCallback(
    async (i: Item) => {
      const { editors, say } = now.current,
        done = i.kind === "open",
        mark = done ? "x" : " ";
      const text = editors?.docText(i.path);
      if (editors && text != null) {
        let start = 0;
        for (let n = 1; n < i.line && start >= 0; n++) start = text.indexOf("\n", start) + 1 || -1;
        if (start < 0 || text[start + i.col - 1] !== "[" || text[start + i.col + 1] !== "]") {
          look();
          return;
        }
        if (!editors.edit(i.path, [{ from: start + i.col, to: start + i.col + 1, insert: mark }]))
          say(t("todo.readOnly", { file: baseName(i.path) }));
        look();
        return;
      }
      const at = where(i.path);
      if (!at) return;
      // (Shown as done at once; the folder's change brings the real state a moment later.)
      const flip = (kind: "open" | "done") =>
        setDisk((d) => {
          if (!d) return d;
          const l = d.byPath.get(i.path);
          if (!l) return d;
          const byPath = new Map(d.byPath);
          byPath.set(
            i.path,
            l.map((x) =>
              x.line === i.line && x.col === i.col
                ? {
                    ...x,
                    kind,
                    src: x.src ? x.src.slice(0, x.col) + (kind === "done" ? "x" : " ") + x.src.slice(x.col + 1) : x.src,
                  }
                : x,
            ),
          );
          return { ...d, byPath };
        });
      flip(done ? "done" : "open");
      try {
        await post("/api/code/x/todos/tick", {
          root: at.root,
          path: at.rel,
          line: i.line,
          col: i.col,
          done,
          expect: i.src,
        });
      } catch (e) {
        flip(done ? "open" : "done");
        say(
          done
            ? t("todo.tickError", { file: baseName(i.path), error: (e as Error).message })
            : t("todo.untickError", { file: baseName(i.path), error: (e as Error).message }),
        );
        void scan();
      }
    },
    [look, scan, where, t],
  );
}
