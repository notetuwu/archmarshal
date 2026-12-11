import { useId } from "react";

// Archmarshal's mark: the crossed swords of the Erzmarschall. The front sword is the accent, the one behind
// a darker shade of it, split down its ridge; a gap is cut out of the back sword around the front blade.
// Same drawing as public/archmarshal-mark.svg (the tab icon), but in the theme's accent. Sized like an icon (1em).
const FRONT = "translate(16 13.8) scale(1.02) rotate(40) translate(-16 -10)";
const BACK = "translate(16 13.8) scale(1.02) rotate(-40) translate(-16 -10)";
const BLADE = "M16 0 18.5 4.6 18.3 18H13.7L13.5 4.6Z";

export function Mark({ className = "" }: { className?: string }) {
  const gap = useId();
  const dark = "color-mix(in srgb, var(--accent) 55%, #000)";
  const mid = "color-mix(in srgb, var(--accent) 72%, #000)";
  return (
    <svg className={`lucide am-mark ${className}`} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <mask id={gap} maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
          <rect width="32" height="32" fill="#fff" />
          <path transform={FRONT} fill="#000" stroke="#000" strokeWidth="2" strokeLinejoin="round" d={BLADE} />
        </mask>
      </defs>
      <g mask={`url(#${gap})`}>
        <g transform={BACK} style={{ fill: dark }}>
          <rect x="9.5" y="17.8" width="13" height="3" rx="1.5" />
          <rect x="14.6" y="20.4" width="2.8" height="5.6" rx="1.4" />
          <path d="M16 0 18.5 4.6 18.3 18H16Z" />
          <path style={{ fill: mid }} d="M16 0 13.5 4.6 13.7 18H16Z" />
        </g>
      </g>
      <g transform={FRONT} style={{ fill: "var(--accent)" }}>
        <rect x="9.5" y="17.8" width="13" height="3" rx="1.5" />
        <rect x="14.6" y="20.4" width="2.8" height="5.6" rx="1.4" />
        <path d={BLADE} />
      </g>
    </svg>
  );
}
