// Settings → Phone, the pairing code: a QR code of the link, until when it works, and the address.
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import qrcode from "qrcode-generator";
import { formatTime } from "../../../i18n/format";

export function PairCode({ code }: { code: { link: string; until: number } }) {
  const { t } = useTranslation("settings");
  // (Made once per code, not at every render.)
  const qr = useMemo(() => {
    const q = qrcode(0, "M");
    q.addData(code.link);
    q.make();
    return q.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
  }, [code.link]);
  return (
    <div className="ph-code">
      <div className="ph-qr" dangerouslySetInnerHTML={{ __html: qr }} />
      <span>
        <b>{t("phone.scan")}</b>
        <small>{t("phone.until", { time: formatTime(code.until) })}</small>
        <code>{code.link.replace(/#pair=.*/, "")}</code>
      </span>
    </div>
  );
}
