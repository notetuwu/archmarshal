// Archmarshal from the person's phone (Settings → Phone). The server answers only this computer (main.ts, refused): a
// request for another address (Tailscale's, which passes the phone's requests on to this computer) is let in only
// from a device that was paired, and only while phone access is on. Pairing: Settings shows a code (a QR code and a
// link, for ten minutes, once); the phone that opens it is given a key of its own as a cookie, which Settings lists
// and can take back. Never the terminals (their WebSockets stay this computer's), never the MCP line of code chats.
//
//   GET    /api/remote                 → { on, devices, setup, tailscale } (this computer only)
//   PUT    /api/remote                 { on }                               (this computer only)
//   POST   /api/remote/pair            → { token, until }                  (this computer only)
//   DELETE /api/remote/devices/:id                                         (this computer only)
//   POST   /api/remote/setup           { port } → installs, signs in, serves (this computer only)
//   POST   /api/remote/claim           { token, name }                     (the phone: sets its cookie)
//   GET    /api/remote/me              → { paired } for the phone's page
export { deviceOf, isLocalHost } from "./devices";
export { useTools } from "./tailscale";
export { HTTPS_PAGE } from "./setup";
export { handleRemote } from "./routes";
