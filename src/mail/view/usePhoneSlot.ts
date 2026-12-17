// On the phone: Mail's places live in the phone's drawer (its slot, phone/Phone.tsx), the accounts in a sheet.
import { useEffect, useState } from "react";

export function usePhoneSlot(phone?: boolean) {
  const [slot, setSlot] = useState<HTMLElement | null>(null),
    [acctSheet, setAcctSheet] = useState(false);
  useEffect(() => {
    if (!phone) return;
    const find = () => setSlot(document.getElementById("ph-drawer-mail"));
    find();
    window.addEventListener("phone:drawer-slot", find);
    return () => window.removeEventListener("phone:drawer-slot", find);
  }, [phone]);
  const drawer = (open: boolean) => {
    if (phone) window.dispatchEvent(new CustomEvent("phone:drawer", { detail: open }));
  };
  return { slot, acctSheet, setAcctSheet, drawer };
}
