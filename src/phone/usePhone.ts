// Whether the phone's page is shown: a window narrower than PHONE_PX, or a low touch screen (a phone sideways).
import { useEffect, useState } from "react";

/** Below this width the phone's page is shown; on a touch screen this low too (a phone turned sideways). */
export const PHONE_PX = 700;
const query = `(max-width: ${PHONE_PX}px), (pointer: coarse) and (max-height: 500px)`;
export function usePhone(): boolean {
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query),
      on = () => setPhone(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return phone;
}
