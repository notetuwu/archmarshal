// Drive as a guest sees it (src/guest.tsx, served by the share server): the same page, limited to what's shared with
// them. GUEST is set once, before the page is drawn; the parts of Drive that only the owner has (adding drives, pins,
// renaming, deleting, moving, colours, sharing, the activity, editing) leave themselves out when it's on.
export let GUEST = false;
/** The signed-in guest's address, and signing out (the share server's /sign-out). */
export const guest = { email: "", signOut: () => {} };
export function setGuest(email: string, signOut: () => void) {
  GUEST = true;
  guest.email = email;
  guest.signOut = signOut;
}
