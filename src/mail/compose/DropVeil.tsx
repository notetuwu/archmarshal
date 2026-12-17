// What the compose window shows while files are dragged over it: where pictures go into the text, and where files
// are attached.
import { ImagePlus, Paperclip } from "lucide-react";
import { useTranslation } from "react-i18next";

interface Props {
  over: "files" | "images";
  dropped: () => void;
  picture: (list: Iterable<File>) => void;
}

export function DropVeil({ over, dropped, picture }: Props) {
  const { t } = useTranslation("mail");
  return (
    <div className={`compose-drop${over === "images" ? " two" : ""}`}>
      {over === "images" && (
        <div
          className="compose-zone"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            dropped();
            picture([...e.dataTransfer.files]);
          }}
        >
          <ImagePlus />
          <b>{t("compose.dropInText")}</b>
          <span>{t("compose.dropInTextHint")}</span>
        </div>
      )}
      <div className="compose-zone">
        <Paperclip />
        <b>{t("compose.dropAttach")}</b>
        <span>{over === "images" ? t("compose.dropAsFiles") : t("compose.dropFiles")}</span>
      </div>
    </div>
  );
}
