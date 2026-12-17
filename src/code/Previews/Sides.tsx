// Previews beside a file's text, or in its place: a picture file as the picture, the picture an SVG's text draws, and
// Markdown as it reads.
import { useEffect, useMemo, useState } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslation } from "react-i18next";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { rawUrl } from "../files";
import { Canvas } from "./Canvas";

/** A picture file (png, jpg, gif, webp…), shown as the picture. `v`: a number that changes when the file does. */
export function ImageView({
  root,
  path,
  v,
  onSize,
}: {
  root: string;
  path: string;
  v: number;
  onSize: (w: number, h: number) => void;
}) {
  const { t } = useTranslation("code");
  const [bad, setBad] = useState(0);
  if (bad === v)
    return (
      <div className="cs-none warn">
        <TriangleAlert />
        <span>{t("previews.imageError")}</span>
        <button type="button" className="btn small" onClick={() => setBad(-1)}>
          <RefreshCw /> {t("common:actions.tryAgain")}
        </button>
      </div>
    );
  return <Canvas key={bad} src={rawUrl(root, path, v)} alt={path} onSize={onSize} onError={() => setBad(v)} />;
}

/** The picture an SVG's text draws, beside the text. It's given to an <img> as an address made of the text, never put
 *  into the page, so nothing in it runs. While the text is being typed and isn't a picture, the last one that was stays. */
export function SvgSide({ text, name }: { text: string; name: string }) {
  const { t } = useTranslation("code");
  const src = useMemo(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`, [text]);
  const [good, setGood] = useState(src);
  const [bad, setBad] = useState(false);
  // (Tried out of sight first: a text that isn't a picture yet doesn't blank the one that's shown.)
  useEffect(() => {
    let on = true;
    const img = new Image();
    img.onload = () => {
      if (on) {
        setGood(src);
        setBad(false);
      }
    };
    img.onerror = () => {
      if (on) setBad(true);
    };
    img.src = src;
    return () => {
      on = false;
    };
  }, [src]);
  return (
    <div className="cs-sideview">
      <Canvas src={good} alt={name} ground />
      {bad && (
        <div className="cs-sideview-note">
          <TriangleAlert /> {t("previews.svgInvalid")}
        </div>
      )}
    </div>
  );
}

// The plugins and parts Markdown is given, made once instead of anew on every render.
const PLUGINS = [remarkGfm];
const PARTS: Components = { a: ({ node: _node, ...p }) => <a {...p} target="_blank" rel="noreferrer" /> };

/** Markdown as it reads, beside its text: the chat's look. */
export function MarkdownSide({ text }: { text: string }) {
  // (The lines on top of a file between two "---" are its label, not its text.)
  const body = useMemo(() => {
    const end = text.startsWith("---") ? text.indexOf("\n---", 3) : -1;
    return end < 0 ? text : text.slice(text.indexOf("\n", end + 1) + 1);
  }, [text]);
  return (
    <div className="cs-sideview">
      <div className="cs-read md">
        <Markdown remarkPlugins={PLUGINS} components={PARTS}>
          {body}
        </Markdown>
      </div>
    </div>
  );
}
