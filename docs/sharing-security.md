# Sharing Drive folders: security

What protects a shared Drive folder, for anyone reviewing it. The code is in `server/share/`, `server/locked.ts`,
`server/drive/safe.ts`, `server/drive/send.ts` and `server/drive/pictures.ts`; the tests that prove each point are named beside it. A review on
2026-12-15 found a number of holes, and three more the same day others; each is closed and has a test in
`tests/drive-share-holes.test.ts` (called **holes** below) or `tests/drive-share-locked.test.ts` (**locked**), unless another is named.

## What's exposed, and to whom

- **The share server** (`server/share/listen.ts`) listens on `127.0.0.1` only. From outside it's reached through
  Tailscale Funnel on **port 8443** (`server/share/funnel.ts`), with Tailscale's certificate. Anyone on the internet
  can reach it; the address is public (certificate transparency logs list `*.ts.net` names).
- **Archmarshal itself** (chats, settings, terminals, models, the owner's Drive API) stays on 443 behind
  `tailscale serve`, **tailnet only**. Funnel is never switched on there, and taking sharing down removes only 8443
  (`funnel --https=8443 off`, never `funnel reset`). `tests/drive-share-mail.test.ts`.
- **On the tailnet, only a paired phone gets in.** A request counts as this computer's own only when its `Host` is local
  *and* no proxy passed it on (`isLocalHost` in `server/remote.ts`: Tailscale adds `X-Forwarded-For` to every request).
  The `Host` alone is whatever the visitor writes: until the second review, any device of the tailnet could say
  `localhost` and have everything, terminals included. `tests/remote.test.ts`.
- **While developing** (`npm run dev`), 443 leads to Vite, which hands out this folder's files to any device of the
  tailnet. `vite.config.ts` (`onlyThePage`) lets it serve only what the page is made of, never `data/`. Not covered by a
  test: after changing it, ask for `/data/settings.json`; it must answer 403.
- The share server has **no route** to anything but shares, and never reads Archmarshal's settings (the theme is handed
  to it, `page.ts`). Checked structurally in `tests/drive-share.test.ts`.

## In processes of their own

Until the fourth review the share server ran inside Archmarshal: a code-execution bug in it would have had everything.
What strangers' bytes touch now runs apart (**locked**):

| | Does | Can |
| --- | --- | --- |
| **The front** (`guest.ts`, `listen.ts`, started by `front.ts`) | Answers the internet: reads requests, sends files, reads folders, previews documents | Read what's shared right now and the built page |
| **The picture readers** (`pictures-child.ts`, started by `pictures.ts`; one for guests, one for the owner) | Make JPEGs of pictures, guests' uploads among them (`sharp`, libheif) | Read their own packages; they're handed a picture's bytes |
| **Archmarshal** (`desk.ts`, `access.ts`, `uploads.ts`) | Decides who a visitor is and what they may reach, and writes uploads, sign-ins and logs | Everything, as before, but it parses no HTTP of strangers and opens no picture of theirs |

- **The locks** (`server/locked.ts`): Node's permission model (reads only what it's given, writes nothing, starts no
  program and no thread); on Windows a **low integrity** process too, which Windows itself refuses to let change the
  person's files, settings or other programs, whatever code runs in it; none of Archmarshal's environment; a limit on its
  memory. The low mark comes from a copy of the program in `data/runtime/`, compared by its SHA-256 before each start. Where
  the disk can't hold such marks (FAT), Settings → Sharing says that this lock is missing.
- **The front decides nothing.** Every question it asks comes with the visitor's cookies, and the desk checks it from the
  start: taken over, it could ask what its visitors may ask. It gets no keys, no list of shares, and no sign-in but those
  passing through it. New routes go into `desk.ts`; the front must not be given a path by anyone but the desk.
- **What it may read** is fixed when it starts. When the shared folders change another one takes over the port, and the one
  before finishes what's under way and ends.
- **It can fall over** or hang without Archmarshal: it's started again on the same port, and half uploads are removed.
- Writing anything, for a guest, is only in `uploads.ts`, which keeps all the limits on it.

## Turning it off

Settings → Sharing; the state is in `data/drive-sharing.json` (`state.ts`). `tests/drive-share-mail.test.ts`
("pauses…").

- **Pause**: the share server's process is ended (connections cut, uploads under way dropped) and Funnel is ended. Nothing
  starts it again until Resume: `startShareServer` itself refuses, so a restart, a new share or a setup that was under
  way can't. Shares, links and sign-ins are kept. If Tailscale doesn't confirm that Funnel is off, the page says so and
  it's tried again every minute. Allowed from a paired phone; Resume only on the computer.
- **Stop sharing**: the same, and every share, override, link, sign-in and known device is removed.
- A state file that can't be read counts as paused.
- **The list of shares** (`data/drive-shares.json`) is replaced whole, never written in place (`server/files.ts`). One that can't
  be read opens nothing, is never written over, and says so in Settings → Sharing: taken for empty, a folder closed to
  someone was open the next time the one above it was shared. **locked**
- **When Archmarshal quits**, Funnel is ended, and opened again when it starts. After a crash Funnel stays on and points
  at a port nobody answers: that port is a random one between 21000 and 44000, kept, so that another program is
  unlikely to take it.

## Who gets in

- **Only invited people.** A visitor who never had access can ask for nothing: the page says they need an invite, and
  `/request-code` and `/verify-code` refuse before reading or counting anything. So a stranger can't find out who is
  shared with, have mails sent, or use up a guest's codes. `tests/drive-share.test.ts`, **holes**.
- **Invite links**: 18 random bytes (base64url), only a SHA-256 hash stored, **one use**, seven days (`tokens.ts`).
  Opening the link shows a page with a button, and only pressing it (a POST) redeems it and sets the session cookie: chat
  and mail programs open links themselves to show a preview, which used the link up. **holes**
  Void once the share is removed. Never written to the log. A link that's valid works
  whatever wrong tries others make.
- **Known devices**: a browser that has been signed in keeps a second cookie (`am_share_device`, 32 random bytes, hash
  stored, half a year). It opens nothing. It only says which address may be sent a code there, so a guest whose session
  ran out can sign in again. The address can't be chosen.
- **Codes**: six digits from `crypto.randomInt`, hashed, ten minutes, one use, and spent after five wrong tries.
- **Sessions**: 32 random bytes, hash stored, **fourteen days**, at most ten per address (oldest dropped). Cookie
  `am_share`: `HttpOnly; Secure; SameSite=Strict; Path=/`. Sign-out deletes the session server-side.
- A session is an **address**; what it may see is read fresh from the shares and overrides on **every request**. When an
  address's last share is removed, its sessions, links and known devices go too: sharing with it again later starts
  with a new invite.

## Limits (`limits.ts`, all in memory)

| What | Limit |
| --- | --- |
| Any request, per visitor | 600 / minute, 150 at once |
| A request's body | 15 seconds to arrive, then the connection is cut (a signed-in guest's upload: 60 seconds of silence) |
| Failed invite links or codes | 8 / minute per visitor, 300 / minute overall |
| Wrong tries at one code | 5, then it's spent |
| Codes mailed (known devices only) | 1 / minute and 5 / hour per address, 10 / hour per visitor, 40 / hour overall |
| Thumbnails and previews | 2 at once for all guests, the rest wait |
| Folders read | 4 at once for all guests, the rest wait; a large one gives others their turn in between |
| Uploads per guest | 6 at once, 5000 files and 50 GB a day (the owner can reset a guest's day in Settings → Sharing); refused if the disk would keep < 10 GB free, counting what's still on its way |
| Thumbnails kept | 1 GB, those not looked at for longest go first; none are made when the disk has < 2 GB left |
| Counters kept | 50,000, each forgotten after an hour |

The visitor is the last `X-Forwarded-For` entry, believed only from a loopback socket. Tailscale sets that header itself
and replaces what the visitor sent (`ipn/ipnlocal/serve.go`, `addProxyForwardedHeaders`; read on 2026-12-15). An
IPv6 visitor counts by their /64 network.

## What a guest can reach

Every path goes through **`placeIn()` in `access.ts`**, and every listing is filtered by the same check (`kept()`). There is one
set of guest routes (`desk.ts`); a new one must take its path from there.

- `safe.ts`: `..`, absolute paths, drive letters, backslashes, NUL, `:` (alternate data streams), control characters
  and `<>"|?*` are refused, after decoding repeatedly; **links and junctions** anywhere on the way are refused; the
  resolved real path must be under the share's folder. On Windows, names ending in a dot or space and device names
  (`CON`, `NUL`, `COM1`…) are refused too.
- **The disk the system is on** (`C:`, or `/` on a Mac and Linux) can't be added as a drive, nor shared whole if it was one
  before (`server/drive/private.ts`, `isSystemDisk`). Single folders of it can. **holes**
- **Never shared**, whatever is (`store.ts` `neverShared`, the lists in `private.ts`): **everything whose name starts with a dot**
  (`.ssh`, `.git`, `.env`, `.cargo`…), `AppData`, files that hold keys by their name or ending (`server.key`, `.pem`, `.ppk`, `.kdbx`,
  `.pfx`, `prod.env`, `id_ed25519_work`, `credentials.json`…; a Keynote presentation also ends in `.key` and is let through. **locked**), a drive's `.trash`, a disk's recycle bin and `System Volume
  Information`, and any Archmarshal data folder (this
  copy's, or another's, known by its files). **holes**
- **Overrides** ("none", "view", "upload" for one address at one path) are compared against the path's **real spelling
  on disk** (`canonicalRel`), and case-insensitively on Windows, so `BETA`, `Beta.` or the 8.3 short name can't slip past
  one on `Beta`.
- An override **stays with its folder**: it's kept with the folder's number on the disk (`fid`), so renaming or moving it,
  in Archmarshal or in Explorer, doesn't open it. The old path stays closed as well. An "upload" override never passes to
  another folder that takes the old name. **holes**
- An override holds **whichever drive the folder is reached through** (a disk, and a folder of it added as a drive as well),
  also when the closed folder lies above the other drive. An "upload" override counts only in its own drive. **holes**
- **A closed folder closes everything in it**: no override further down, whatever it says, opens a part of it, and the owner
  is told to open the closed one first. Otherwise the nearest override above a path holds. **holes**,
  `tests/drive-share-overrides.test.ts`
- **A closed file stays closed when a program saves it anew** (a new file in the old one's place) and it's renamed after
  that: the share server looks at closed files every 15 seconds and follows the new one, and a file is also known by when it
  was made, which Windows and most programs keep. **holes**
- A path is used **as it's given**, never decoded again (only looked at decoded, for `..`): a folder really called
  `My%20pay` is closed as that. **holes**
- A share of a folder stays with **that folder** (its number on the disk): another that takes its name later isn't shared
  until the owner shares it. A shared file goes by its name, as programs save by replacing the file; a folder that takes its
  name isn't shared. **holes**, **locked**
- A guest's access is the **union** of their shares, minus "none" overrides. A file share reaches its one file only,
  isn't listed with what lies beside it, and never takes uploads.
- An "upload" share counts only while its own folder is there: another that takes the name gets none of it, through a share
  of the folder above either. **holes**
- The owner's **descriptions** of shared items are shown to guests (read only). Activity and who else has access aren't.
- **Changes**: only uploads, only where the share or an override says "upload", always a new file (`wx`), size announced
  up front (`Content-Length`, else 411) and enforced while streaming; a truncated upload is deleted. Everything else that
  changes the folder is refused (403).

## What a guest may add (`upload-names.ts`)

- Refused: files that act by lying in a folder (`desktop.ini`, `.lnk`, `.url`, `.scf`, `.library-ms`, `.theme`…, which make
  Explorer contact another computer), names starting with a dot, an AI's instruction files (`CLAUDE.md`, `AGENTS.md`, `SKILL.md`…),
  names with characters that turn the reading direction, and anything into a dot folder (`.git`, `.vscode`…) or
  `node_modules`.
- Refused as well: **programs and code** (`.exe`, `.dll`, `.exe.config`, `.bat`, `.ps1`, `.py`, `.js`, `package.json`, `Makefile`…),
  as an installer loads a DLL beside it and Python a `json.py` without a warning. In a zip they're let in. Names with a
  long gap before their ending too. And what connects, mounts or holds programs: `.rdp`, `.wsb`, `.diagcab`, `.iso`, `.vhdx`, Office files
  with macros, `.iqy`… It's a list of what's known to run, not proof that nothing else does. **holes**
- On Windows every upload is marked as **come from the internet** (`Zone.Identifier`), so SmartScreen and Office's
  Protected View apply as they do to a download.

## What the browser may do

- Every answer: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: SAMEORIGIN`,
  `Cross-Origin-Opener-Policy` and `-Resource-Policy: same-origin`, `Permissions-Policy` (no camera, microphone,
  location), `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` unless a route sets its own, and
  HSTS on the public address.
- **The guest's page** (`dist/guest.html`): `script-src 'self'` (it has no inline script), `connect-src 'self'`,
  `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`.
- **Served files**: `sandbox; default-src 'none'` (no scripts, whatever the file holds, HTML and SVG included), framed
  only by the page itself. PDFs get only `frame-ancestors 'self'` (the browser's PDF viewer doesn't run sandboxed).
- Requests: the `Host` must be `127.0.0.1`, `localhost` or a `*.ts.net` name (DNS rebinding → 421); an `Origin` that
  isn't the server's own is refused; a request the browser marks `Sec-Fetch-Site: cross-site` is refused, except opening
  `/` or an invite link as a page of its own (a click in webmail).
- **Errors** say nothing of this computer: only messages written for guests are sent, anything else is "Something went
  wrong."
- A Markdown file's pictures aren't fetched when it's opened in Drive, by the owner or a guest: they're links.

## Parsing untrusted files

Guests can upload files that are later previewed or thumbnailed.

- Previews (`server/drive/preview.ts`) read at most 16 KB of text; office files and zips go through a small zip reader
  of its own: each part at most 8 MB unpacked, at most 5000 directory entries, only the first 512 KB of a part looked at,
  in **one pass forward**. No pattern there may look for a closing `>` from every `<`: that took 78 seconds on a file of
  790 bytes. **holes** ("keep it busy with a crafted document")
- `sharp` goes by what's in a file, not by its name, so it may only read JPEG, PNG, WebP, GIF, TIFF and AVIF
  (`pictures-child.ts`, `sharp.block`). An SVG named `a.jpg` was drawn, and an SVG shows other files of its folder and those in it: it could show
  a folder closed to that guest. Never let SVG in again. A thumbnail may take 20 seconds. **holes**
- Thumbnails use `sharp` (libvips) and, for HEIC, libheif, in the locked picture readers: at most 120 million pixels, looked at
  before unpacking; a HEIC picture that takes over two minutes ends its process. One that takes the process down takes only
  itself. **locked**
- A file is opened before anything is answered (`send.ts`): one that can't be read is a 403, and it's closed however the
  download ends.

## Logged

Guest requests in `data/drive-shares.log`, strangers' in `data/drive-shares-visitors.log` (time, address, method and
path, status). What was opened, downloaded or uploaded, and sign-ins, are also in `data/drive-shares-files.log`, the same thing
by the same guest once in ten minutes, so asking over and over doesn't push it out; and guests' uploads keep at most half
of Drive's activity list. **holes** Each is kept to 5 MB and one older file; a line to about 400 characters; requests past the limit aren't
written.

## Known residual risks

1. The locked processes run as the owner's Windows user. Against a mistake in a script the permission model holds; against one
   in Node or a library's own program (native code) only Windows' lock does, and that keeps it from **changing** things, not
   from **reading** what that user can read, nor from using the network. A Windows account of its own would close that; it needs
   an administrator and changes the permissions of every shared folder. On a Mac and Linux there's only the permission model.
2. `sharp`/libvips, libheif, Node's `zlib` and its HTTP server read what strangers send. Keep them up to date.
3. Many visitors together (a botnet) can still keep the share server busy; nobody gets in that way. Pause is the answer.
4. The app's built JavaScript and the owner's theme colours are public without signing in (no data, no keys).
5. Limits live in memory: a restart resets them.
6. An "upload" share on a folder with programs or code in it: what's known to run is refused, but a tool may read other files
   as well. Share such folders to look at only.
7. An override's folder moved to **another disk** is a copy with a new number: its override doesn't go along. The old
   path stays closed.
8. Sharing a user folder, or another disk whole (at a drive's top: right-click on empty space), shares everything in it that isn't
   named above: documents, photos, password files under other names. The front may then read all of it, what's closed to a
   guest and Archmarshal's own data folder included if they lie in it; only the desk keeps those back. Archmarshal says so when sharing, but doesn't stop it. Share the folders meant for it.
9. What guests upload may be read by an AI working with it later, and may hold text written to mislead it.
10. Node itself answers the internet here: keep it up to date.
11. The guest address and the phone's address are the same host on different ports, and browsers send cookies to both.
   Each server checks the other's `Origin` and ignores its cookies.
