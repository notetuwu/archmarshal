// Addresses as the share dialog takes them (EmailChips.tsx).

/** An address as shares and invites keep it: trimmed and lower-cased (the same rule as the server's, store.ts). */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const clean = (s: string) => s.trim().toLowerCase();

/** What's typed or pasted, as addresses: split at commas, semicolons and spaces, cleaned, empty ones left out. */
export const splitAddresses = (text: string) =>
  text
    .split(/[,;\s]+/)
    .map(clean)
    .filter(Boolean);
