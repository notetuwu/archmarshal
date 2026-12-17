// A person as a round badge: their initials, on a colour that's always the same for the same name.
export function Avatar({ name, big }: { name: string; big?: boolean }) {
  const words = name
    .replace(/[^\p{L}\p{N}\s@.]/gu, " ")
    .trim()
    .split(/[\s@.]+/)
    .filter(Boolean);
  const initials = ((words[0]?.[0] || "?") + (words.length > 1 ? words[1][0] : "")).toUpperCase();
  let hue = 0;
  for (const ch of name) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
  return (
    <span className={`avatar${big ? " big" : ""}`} style={{ background: `oklch(48% 0.1 ${hue})` }} aria-hidden>
      {initials}
    </span>
  );
}
