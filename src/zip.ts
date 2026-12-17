// A zip file of text files, made on the page: every file stored as it is (no compression), names in UTF-8, folders
// only as they appear in the names. Enough to hand over the files of a chat in one download.

const TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(bytes: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A name as it goes into the zip: "/" between folders, none at the start, no way out of the folder it's unpacked
 *  into, and not the same as an earlier one. */
function pathOf(name: string, taken: Set<string>) {
  const path =
    name
      .replace(/\\/g, "/")
      .split("/")
      .filter((s) => s && s !== "." && s !== "..")
      .join("/") || "file.txt";
  let own = path;
  for (let n = 2; taken.has(own.toLowerCase()); n++) own = path.replace(/(\.[^./]*)?$/, ` (${n})$1`);
  taken.add(own.toLowerCase());
  return own;
}

export function zip(files: { name: string; text: string }[], at = new Date()): Blob {
  const utf8 = new TextEncoder(),
    taken = new Set<string>();
  const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
  const date = (Math.max(0, at.getFullYear() - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
  const body: Uint8Array[] = [],
    list: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = utf8.encode(pathOf(f.name, taken)),
      data = utf8.encode(f.text),
      crc = crc32(data);
    // What both headers say about the file: version needed 2.0, names in UTF-8 (bit 11), stored, when, checksum, sizes.
    const about = (v: DataView, o: number) => {
      v.setUint16(o, 20, true);
      v.setUint16(o + 2, 0x0800, true);
      v.setUint16(o + 4, 0, true);
      v.setUint16(o + 6, time, true);
      v.setUint16(o + 8, date, true);
      v.setUint32(o + 10, crc, true);
      v.setUint32(o + 14, data.length, true);
      v.setUint32(o + 18, data.length, true);
      v.setUint16(o + 22, name.length, true);
      v.setUint16(o + 24, 0, true);
    };
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    about(local, 4);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    about(entry, 6);
    entry.setUint32(42, offset, true);
    body.push(new Uint8Array(local.buffer), name, data);
    list.push(new Uint8Array(entry.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const listSize = list.reduce((n, b) => n + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, listSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...body, ...list, new Uint8Array(end.buffer)] as BlobPart[], { type: "application/zip" });
}
