// Writing a file so that it's either the old one or the new one, whole, whatever happens meanwhile (the program ends, the
// power goes, the disk is full): the text goes into a file beside it first, is put on the disk for good, and takes the
// other's place in one step. For what must never be found half-written, like who may open what (server/share/).
import fs from "node:fs";
import path from "node:path";

/** Waits without giving way (these writes are all done in one go). */
const hold = (ms: number) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function writeWhole(file: string, text: string, mode = 0o600): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  try {
    const fd = fs.openSync(tmp, "w", mode);
    try {
      fs.writeFileSync(fd, text);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    // (Windows refuses while a virus scanner or a backup has the old one open: tried again for a moment.)
    for (let i = 0; ; i++) {
      try {
        fs.renameSync(tmp, file);
        return;
      } catch (e) {
        if (i >= 6 || !["EPERM", "EACCES", "EBUSY"].includes((e as NodeJS.ErrnoException).code || "")) throw e;
        hold(10 * (i + 1));
      }
    }
  } catch (e) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* left there: written over next time */
    }
    throw e;
  }
}
