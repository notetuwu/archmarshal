// The picture a browser step took, small beside its words.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { openShotGallery } from "../../PictureView";
import { shotUrl } from "../../loop/loop";

/** The picture a step took, small beside its words; a click shows it large, with the chat's other pictures to click
 *  through. (It doesn't fold the step: it has its own business.) */
export function ShotThumb({
  chatId,
  name,
  all,
}: {
  chatId: string;
  name: string;
  all?: { name: string; of?: string }[];
}) {
  const { t } = useTranslation("code");
  const [bad, setBad] = useState(false);
  if (bad) return null;
  return (
    <button
      type="button"
      className="steps-shot-btn"
      title={t("stepsCode.shotTip")}
      onClick={(e) => {
        e.stopPropagation();
        openShotGallery(chatId, all, name);
      }}
    >
      <img
        src={shotUrl(chatId, name)}
        alt={t("stepsCode.shotAlt")}
        loading="lazy"
        draggable={false}
        onError={() => setBad(true)}
      />
    </button>
  );
}
