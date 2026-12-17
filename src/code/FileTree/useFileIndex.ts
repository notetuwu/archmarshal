// Every file of a folder by path, for finding one by name (the field above the tree, Ctrl+P).
import { useEffect, useRef, useState } from "react";
import { getTree } from "../files";

/** Every file of the folder by path, for finding one by name: the tree is walked folder by folder (left-out folders
 *  skipped) the first time it's wanted, and again after files came or went. */
export function useFileIndex(root: string | null, wanted: boolean, version: number) {
  const [files, setFiles] = useState<string[]>([]);
  const [walking, setWalking] = useState(false);
  const done = useRef("");
  useEffect(() => {
    setFiles([]);
    done.current = "";
  }, [root]);
  useEffect(() => {
    const key = `${root}|${version}`;
    if (!root || !wanted || done.current === key) return;
    let on = true;
    setWalking(true);
    (async () => {
      const found: string[] = [],
        queue = [""];
      let asked = 0;
      const worker = async () => {
        while (on && queue.length && found.length < 20000 && asked < 3000) {
          const dir = queue.shift()!;
          asked++;
          try {
            for (const e of (await getTree(root, dir)).entries) {
              if (e.ignored) continue;
              if (e.dir) queue.push(e.path);
              else found.push(e.path);
            }
          } catch {
            /* a folder that can't be read: left out */
          }
        }
      };
      // (A few folders at a time; a worker that finds the queue empty while others still read waits for them.)
      for (let round = 0; on && round < 60 && (round === 0 || queue.length); round++) {
        await Promise.all([worker(), worker(), worker(), worker()]);
        if (on && round % 2 === 0) setFiles([...found]);
      }
      if (on) {
        done.current = key;
        setFiles(found);
        setWalking(false);
      }
    })();
    return () => {
      on = false;
    };
  }, [root, wanted, version]);
  return { files, walking };
}
