// The compose window's formatting bar: bold, italic, underline, lists, a link, a picture, clearing the formatting,
// and the switch that shows the model's help.
import type { ReactNode } from "react";
import { Bold, Eraser, Image, Italic, Link, List, ListOrdered, Sparkles, Underline } from "lucide-react";
import { useTranslation } from "react-i18next";
import { aiOn } from "../../side";
import { askText } from "../../Ask";

/** A formatting button: it acts without taking the focus from the text. */
const Tool = ({ title, onUse, children }: { title: string; onUse: () => void; children: ReactNode }) => (
  <button
    type="button"
    className="icon-btn"
    title={title}
    onMouseDown={(e) => {
      e.preventDefault();
      onUse();
    }}
  >
    {children}
  </button>
);

interface Props {
  run: (command: string, value?: string) => void;
  picture: (list: Iterable<File>) => void;
  aiOpen: boolean;
  setAiOpen: (f: (o: boolean) => boolean) => void;
}

export function FormatBar({ run, picture, aiOpen, setAiOpen }: Props) {
  const { t } = useTranslation("mail");
  return (
    <div className="compose-format">
      <Tool title={t("compose.boldTip")} onUse={() => run("bold")}>
        <Bold />
      </Tool>
      <Tool title={t("compose.italicTip")} onUse={() => run("italic")}>
        <Italic />
      </Tool>
      <Tool title={t("compose.underlineTip")} onUse={() => run("underline")}>
        <Underline />
      </Tool>
      <Tool title={t("compose.listTip")} onUse={() => run("insertUnorderedList")}>
        <List />
      </Tool>
      <Tool title={t("compose.numberedTip")} onUse={() => run("insertOrderedList")}>
        <ListOrdered />
      </Tool>
      <Tool
        title={t("compose.linkTip")}
        onUse={async () => {
          const url = await askText({
            title: t("compose.linkTip"),
            label: t("compose.linkPrompt"),
            value: "https://",
          });
          if (url && /^(https?:|mailto:)/i.test(url)) run("createLink", url);
        }}
      >
        <Link />
      </Tool>
      <label className="icon-btn" title={t("compose.pictureTip")}>
        <Image />
        <input
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) picture(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      <Tool title={t("compose.clearFormatTip")} onUse={() => run("removeFormat")}>
        <Eraser />
      </Tool>
      <span className="fill" />
      {aiOn() && (
        <button
          type="button"
          className={`compose-ai-toggle${aiOpen ? " on" : ""}`}
          aria-pressed={aiOpen}
          title={aiOpen ? t("compose.aiHideTip") : t("compose.aiShowTip")}
          onClick={() => setAiOpen((o) => !o)}
        >
          <Sparkles /> {t("compose.ai")}
        </button>
      )}
    </div>
  );
}
