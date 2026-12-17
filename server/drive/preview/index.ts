// What the Drive sidebar's preview card shows of a file that isn't a picture, a video, a PDF or a font (those the page
// draws from the file itself): GET /api/drive/preview (routes.ts) answers a DrivePreview (shared/drive.ts). Everything
// is capped — a text file is read for its first 16 KB, an office file's part for its first 8 MB unpacked, a zip's
// directory for its first entries — so a preview of a huge file is as quick as of a small one. Office files and zips
// are read with the small zip reader below (node:zlib, no package): its central directory, and one entry at a time.
//
// The parts: build.ts (the preview itself), text.ts (texts and tables), zip.ts (the zip reader), xml.ts (office XML).
export { preview } from "./build";
