# Sharing Drive folders: security

What protects a shared Drive folder, for anyone reviewing it. The code is in `server/src/share/`, `server/src/locked/`,
`server/src/drive/safe.rs`, `server/src/drive/send.rs` and `server/src/drive/pictures.rs`; the tests that prove each point are named beside it. A review on
2026-12-15 found a number of holes, and three more the same day others; each is closed and has a test in
`server/src/share/tests/holes*.rs` (called **holes** below) or `server/src/share/tests/locked.rs` (**locked**), unless another is named.
A review on 2026-12-16 of what guests may change and of links for apps closed more: `server/src/share/tests/edit_holes.rs`
(**edit-holes**).

## What's exposed, and to whom

- **The share server** (`server/src/share/listen.rs`) listens on `127.0.0.1` only. From outside it's reached through
  Tailscale Funnel on **port 8443** (`server/src/share/funnel/`), with Tailscale's certificate. Anyone on the internet
  can reach it; the address is public (certificate transparency logs list `*.ts.net` names).
- **Archmarshal itself** (chats, settings, terminals, models, the owner's Drive API) stays on 443 behind
  `tailscale serve`, **tailnet only**. Funnel is never switched on there, and taking sharing down removes only 8443
  (`funnel --https=8443 off`, never `funnel reset`). `server/src/share/tests/` (the mail).
- **On the tailnet, only a paired phone gets in.** A request counts as this computer's own only when its `Host` is local
  *and* no proxy passed it on (`isLocalHost` in `server/src/remote/`: Tailscale adds `X-Forwarded-For` to every request).
  The `Host` alone is whatever the visitor writes: until the second review, any device of the tailnet could say
  `localhost` and have everything, terminals included. `server/src/remote/tests.rs`.
- **While developing** (`npm run dev`), 443 leads to Vite, which hands out this folder's files to any device of the
  tailnet. `vite.config.ts` (`onlyThePage`) lets it serve only what the page is made of, never `data/`. Not covered by a
  test: after changing it, ask for `/data/settings.json`; it must answer 403.
- The share server has **no route** to anything but shares, and never reads Archmarshal's settings (the theme is handed
  to it, `page.rs`). Checked structurally in `server/src/share/tests/`.

## In processes of their own

Until the fourth review the share server ran inside Archmarshal: a code-execution bug in it would have had everything.
What strangers' bytes touch now runs apart (**locked**):

| | Does | Can |
| --- | --- | --- |
| **The front** (`guest/`, `front_child.rs`, `listen.rs`, started by `front.rs`) | Answers the internet: reads requests, sends files, reads folders, previews documents | Read what's shared right now and the built page |
| **The picture readers** (`pictures_main.rs`, started by `pictures.rs`; one for guests, one for the owner) | Make JPEGs of pictures, guests' uploads among them (the `image` crate, libwebp) | Nothing: they're handed a picture's bytes |
| **Archmarshal** (`desk/`, `access.rs`, `uploads.rs`) | Decides who a visitor is and what they may reach, and writes uploads, sign-ins and logs | Everything, as before, but it parses no HTTP of strangers and opens no picture of theirs |

- **The locks** (`server/src/locked/`): the program itself (`archmarshal --locked <name>`) with nothing else running, which
  opens no file, no connection and no program (what it needs comes over its input). On Windows a restricted token, a
  **low integrity** process, which Windows itself refuses to let change the person's files, settings or other programs,
  whatever code runs in it, an AppContainer with no network, a job with a limit on its memory, and mitigations (no child
  processes, no code made at run time); on Linux Landlock and a seccomp filter where the kernel has them; on a Mac the
  system's "pure computation" sandbox. None of Archmarshal's environment. The low mark comes from a copy of the program in
  `data/runtime/`, compared by its SHA-256 before each start. Where
  the disk can't hold such marks (FAT), Settings → Sharing says that this lock is missing.
- **The front decides nothing.** Every question it asks comes with the visitor's cookies, and the desk checks it from the
  start: taken over, it could ask what its visitors may ask. It gets no keys, no list of shares, and no sign-in but those
  passing through it. New routes go into `desk/`; the front must not be given a path by anyone but the desk.
- **What it may read** is fixed when it starts. When the shared folders change another one takes over the port, and the one
  before finishes what's under way and ends.
- **It can fall over** or hang without Archmarshal: it's started again on the same port, and half uploads are removed.
- Writing anything, for a guest, is only in `uploads.rs`, which keeps all the limits on it.

## Turning it off

Settings → Sharing; the state is in `data/drive-sharing.json` (`state.rs`). `server/src/share/tests/` (the mail)
("pauses…").

- **Pause**: the share server's process is ended (connections cut, uploads under way dropped) and Funnel is ended. Nothing
  starts it again until Resume: `startShareServer` itself refuses, so a restart, a new share or a setup that was under
  way can't. Shares, links and sign-ins are kept. If Tailscale doesn't confirm that Funnel is off, the page says so and
  it's tried again every minute. Allowed from a paired phone; Resume only on the computer.
- **Stop sharing**: the same, and every share, override, link, sign-in and known device is removed.
- A state file that can't be read counts as paused.
- **The list of shares** (`data/drive-shares.json`) is replaced whole, never written in place (`server/src/base/files.rs`). One that can't
  be read opens nothing, is never written over, and says so in Settings → Sharing: taken for empty, a folder closed to
  someone was open the next time the one above it was shared. **locked**
- **When Archmarshal quits**, Funnel is ended, and opened again when it starts. After a crash Funnel stays on and points
  at a port nobody answers: that port is a random one between 21000 and 44000, kept, so that another program is
  unlikely to take it.

## Who gets in

- **Only invited people.** A visitor who never had access can ask for nothing: the page says they need an invite, and
  `/request-code` and `/verify-code` refuse before reading or counting anything. So a stranger can't find out who is
  shared with, have mails sent, or use up a guest's codes. `server/src/share/tests/`, **holes**.
- **Invite links**: 18 random bytes (base64url), only a SHA-256 hash stored, **one use**, seven days (`tokens.rs`).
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

## Links for apps (`applinks.rs`)

A program (the trip planner, on someone's own computer) can't carry a guest's HttpOnly cookie, so a guest or the owner
can make a **link for apps** to one folder: `https://<public address>:8443/app#<token>`. `server/src/share/tests/applinks.rs`.

- **Whoever holds the link gets that access**, from anywhere, without signing in: it's like a password. It's revocable at
  any time (the guest page's "Copy link for apps…" dialog for a guest's own, Settings → Sharing for every one), and has no
  expiry of its own.
- **The token**: 32 random bytes (base64url), only a SHA-256 hash stored, in `data/drive-share-applinks.json` (replaced
  whole). It sits after the `#`, so a browser never sends it and it's never in a request line or a log; opening the link
  in a browser shows a page saying it's for an app, and takes the token out of the address bar. A program sends it as
  `Authorization: Bearer <token>`. Logged as `app:<address>` or `app:owner`, never the token.
- **One set of routes**: the guest routes in `desk/`, with the token as a second credential next to the session cookie.
  A request with an `Authorization` header is judged by it alone: its cookies are dropped in the front, so the two never
  mix (a bad token with a good cookie is a 401). It may use only `state`, `list`, `children`, `file` (with `Range`),
  `thumb`, `preview`, `meta`, `upload` and `PUT file` (below); anything that changes the folder otherwise is a 403, and it can't make links, read
  `/api/me` or sign in. Programs send no `Origin` or `Sec-Fetch-Site`; a request that does is checked like any other.
- **Its folder only**: `/state` answers one drive, the link's own id, whose top is the linked folder. Every path is put under
  that folder (`inLink` in `access.rs`) after `safe.rs`'s `segments` has refused `..` and the like in it, then goes through
  `placeIn()` as a guest's does. A link is held to the folder it was made for by its number on the disk: renamed in Drive or by a
  guest it goes along, and another folder that takes the name isn't it. **edit-holes** Another share of the same guest, or the share's own id, is a 404.
- **A guest's link** acts as that address, every request checked fresh against their current shares and overrides (`placeIn`,
  `kept`, `mayUpload`): a "none" override on the folder or above closes it at once, a "view" override stops its uploads.
  Made to only look (`role` "view"), it does no more whatever they may do, now or later (`appVisitor` leaves the rest out).
  Removing the share removes its links; removing the address's last share removes all of theirs. Made only from a signed-in
  session, for a folder they reach at that moment.
- **The owner's link** acts like a share of its folder with no address: "view", "upload", or "edit" (upload and the delete
  right, which only `PUT file` uses: it still can't delete, rename or move). It's made only for
  a folder that could be shared (`store/` `shareableFolder`: not the system disk, nothing never-shared) and kept with the
  folder's number on the disk, so another folder under its name isn't it; renaming in Drive takes it along. The front may
  read its folder (it's one of what's shared, `front.rs`).
- **Wrong tokens** count as failed tries, the same limit as wrong invite links (8 a minute per visitor, 300 overall), at the
  first request and at an upload's beginning; a right token works whatever others tried.
- **Uploads** keep all of `uploads.rs`'s limits; a guest's link counts in that guest's day, the owner's links in one of
  their own (`app:owner`). Never in another file's place.
- **Versions** (`etag.rs`): every file a link lists has an `etag`, also in `GET meta` and the file's `ETag` header: a hash
  of the file's number on the disk, its size and the time it was last written (to the nanosecond). It says nothing of the
  disk, and no file is read for it.
- **New versions of files** (`PUT /api/drive/file`, for trips several people edit): the one exception to "never in another
  file's place". Only through a link for apps (never a browser's session); only where it may **upload and delete** (the
  user's choice, 2026-12-16: replacing a file needs the delete right; an upload-only link stays add-only; a "view" or
  "none" override stops it); only `.json` files that are there, at most 25 MB, not in a folder no guest changes. It must
  name the version it changed (`If-Match`: none is a 428, another a 412, checked when it begins and again, in line with
  guests' other changes, just before the swap, so of two saves of one version the second gets 412). Whether the link may still do it is
  asked again then too, and if the new version can't be put in place the old one goes back. **edit-holes** The new version is
  written in the drive's `.trash` (which no guest sees, on the same disk), whole and marked as come from the internet,
  then the old one is moved to the trash (**nothing is lost**: each replaced version stays there) and the new one takes its
  place by a link that never goes over a file (one that took the name meanwhile keeps it; the new version gets a free name).
  Recorded in Drive's activity as "update" by `app:…`. Counts in the same day of uploads.
- **Pause** stops them with everything else; **Stop sharing** removes them all.

### The other end: a shared folder as a drive, and apps from it

Archmarshal itself can hold such a link (`server/src/drive/remote.rs`, `remote_ask.rs`), so somebody's folder is a drive here.

- The link is kept in `data/drive-remotes.json` (private to the account) and its token is only ever sent to the address it came
  with: https only (http only for this computer), no redirects followed, and none of the page's own headers passed on. The
  page never gets it. What comes back is served with Drive's own headers (sandboxed, `nosniff`), never the other side's.
- **Apps in it** (`server/src/apps/drive_apps/`, the format in docs/apps.md) are programs that run as the person. So one is only
  installed after a question naming the app, its version and the drive, and only the very package that was shown (its SHA-256 goes
  with the click). An update comes only from the same folder, with a click. The zip must match the size and SHA-256 its
  description gives, no path in it may lead outside its folder, and the start command can only name a program inside it.
- What this doesn't guard against: **whoever may write to that folder decides what runs** on the computers that installed from
  it. The SHA-256 lies beside the zip, so it only catches damage. Give nobody else "upload" on a folder with apps.

## Limits (`limits.rs`, all in memory)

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

Every path goes through **`placeIn()` in `access.rs`**, and every listing is filtered by the same check (`kept()`). There is one
set of guest routes (`desk/`); a new one must take its path from there.

- `safe.rs`: `..`, absolute paths, drive letters, backslashes, NUL, `:` (alternate data streams), control characters
  and `<>"|?*` are refused, after decoding repeatedly; **links and junctions** anywhere on the way are refused; the
  resolved real path must be under the share's folder. On Windows, names ending in a dot or space and device names
  (`CON`, `NUL`, `COM1`…) are refused too.
- **The disk the system is on** (`C:`, or `/` on a Mac and Linux) can't be added as a drive, nor shared whole if it was one
  before (`server/src/drive/private.rs`, `isSystemDisk`). Single folders of it can. **holes**
- **Never shared**, whatever is (`store/` `neverShared`, the lists in `private.rs`): **everything whose name starts with a dot**
  (`.ssh`, `.git`, `.env`, `.cargo`…), `AppData`, files that hold keys by their name or ending (`server.key`, `.pem`, `.ppk`, `.kdbx`,
  `.pfx`, `prod.env`, `id_ed25519_work`, `credentials.json`…; a Keynote presentation also ends in `.key` and is let through. **locked**), a drive's `.trash`, a disk's recycle bin and `System Volume
  Information`, and any Archmarshal data folder (this
  copy's, or another's, known by its files). **holes**
- **Overrides** ("none", "view", "upload" for one address at one path) are compared against the path's **real spelling
  on disk** (`canonicalRel`), and case-insensitively on Windows, so `BETA`, `Beta.` or the 8.3 short name can't slip past
  one on `Beta`.
- An override **stays with its folder**: it's kept with the folder's number on the disk (`fid`), so renaming or moving it,
  in Archmarshal or in Explorer, doesn't open it. The old path stays closed as well. An override that grants anything (an
  upload, a power) never passes to another folder that takes the old name. **holes**, **guest-edit**
- An override holds **whichever drive the folder is reached through** (a disk, and a folder of it added as a drive as well),
  also when the closed folder lies above the other drive. An override that grants anything counts only in its own drive.
  **holes**, **guest-edit**
- **A closed folder closes everything in it**: no override further down, whatever it says, opens a part of it, and the owner
  is told to open the closed one first. Otherwise the nearest override above a path holds. **holes**,
  `server/src/share/tests/overrides.rs`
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
- **Uploads**: only where the share or an override says "upload", always a new file (`wx`, a taken name gets " (2)"; the one
  exception is a link for apps saving a new `.json` version where it may also delete, see Links for apps), size
  announced up front (`Content-Length`, else 411) and enforced while streaming; a truncated upload is deleted.
- **Other changes** (`edits.rs`): delete, rename, move and make folders are each a power of its own (`may` on a folder share
  or an override), none by default, an "upload" share included (shares from before 2026-12-16 have none). Each is checked
  on Archmarshal's side for every request: a guest granted it nowhere is refused before their request is read; every path
  goes through `placeIn`; the share's own folder is never changed; the power must hold in the folder a thing lies in as well
  (granted on a folder, it's about what's in it, also when the guest reaches that folder through a share of the one above);
  a folder that is one of the owner's drives, or holds one, is never changed; a folder is changed whole only when the power holds for
  everything in it and nothing in it is kept from the guest (never shared, or closed), at most 5,000 entries for all the folders of one request together; nothing in
  `node_modules` (dot names are never shared at all); a new name goes through the same rules as an upload's; a taken name
  is refused (a file is moved by a hard link, which fails at once on a taken name); delete goes to the drive's `.trash`,
  which no guest reaches; nothing is moved into a folder where they may delete or rename from one where they may not
  (**edit-holes**). One change at a time, 120 a minute per guest, 200 things per request; a folder
  made counts in the guest's files for the day. Who asks is looked up anew when their turn comes (`guestNow`), so a right taken
  away, or Pause, also stops what was waiting. **edit-holes**, **guest-edit**
  (`server/src/share/tests/guest_edit.rs`)

## What a guest may add (`upload_names.rs`)

- Refused: files that act by lying in a folder (`desktop.ini`, `.lnk`, `.url`, `.scf`, `.library-ms`, `.theme`…, which make
  Explorer contact another computer), names starting with a dot, an AI's instruction files (`CLAUDE.md`, `AGENTS.md`, `SKILL.md`…),
  the files Archmarshal's data folder is known by (`remote.json`, `google.json`…: beside a `settings.json` one closed the folder
  to everyone, **edit-holes**), names with characters that turn the reading direction, and anything into a dot folder (`.git`, `.vscode`…) or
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

- Previews (`server/src/drive/preview/`) read at most 16 KB of text; office files and zips go through a small zip reader
  of its own: each part at most 8 MB unpacked, at most 5000 directory entries, only the first 512 KB of a part looked at,
  in **one pass forward**. No pattern there may look for a closing `>` from every `<`: that took 78 seconds on a file of
  790 bytes. **holes** ("keep it busy with a crafted document")
- The picture readers go by what's in a file, not by its name, and read only JPEG, PNG, WebP, GIF and TIFF
  (`draw.rs`). An SVG named `a.jpg` was once drawn, and an SVG shows other files of its folder and those in it: it could
  show a folder closed to that guest. Never let SVG in again. A thumbnail may take 20 seconds. **holes**
- Thumbnails are drawn by the `image` crate (and libwebp) in the locked picture readers: at most 120 million pixels,
  looked at before unpacking. HEIC is read by a decoder in plain Rust (heif-oxide), with the same limit on pixels; one that takes over two minutes would end its
  process. One that takes the process down takes only itself. **locked**
- A file is opened before anything is answered (`send.rs`): one that can't be read is a 403, and it's closed however the
  download ends.

## Logged

Guest requests in `data/drive-shares.log`, strangers' in `data/drive-shares-visitors.log` (time, address, method and
path, status). What was opened, downloaded or uploaded, and sign-ins, are also in `data/drive-shares-files.log`, the same thing
by the same guest once in ten minutes, so asking over and over doesn't push it out; and what guests and links for apps did keeps at most half
of Drive's activity list, written once per request (**edit-holes**). **holes** Each is kept to 5 MB and one older file; a line to about 400 characters; requests past the limit aren't
written.

## Known residual risks

1. The locked processes run as the owner's user. The restricted token keeps a Windows one from the person's own files, but
   not from what's open to everyone. A Windows account of its own would close that; it needs an administrator and changes
   the permissions of every shared folder. On a Mac and Linux the locks are only as strong as the kernel's sandbox there.
2. The picture readers (the `image` crate, libwebp), `flate2` and the HTTP server (hyper) read what strangers send. Keep
   them up to date.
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
10. The program itself (hyper, rustls by way of Tailscale) answers the internet here: keep its crates up to date.
11. A guest's link for apps can do all they can there (within reading, uploads and new `.json` versions), also what they're granted
   later, unless they made it to only look (the user's choice, 2026-12-16). The trip planner keeps a photo folder's link in the
   trip, so everyone the trip is shared with has it: such a link should only look.
12. The guest address and the phone's address are the same host on different ports, and browsers send cookies to both.
   Each server checks the other's `Origin` and ignores its cookies.
