// A PDF's first page on the sidebar's preview card (PreviewCard.tsx).
import { useLayoutEffect, useRef, useState } from "react";

/** A PDF's first page: the browser's own PDF drawing at a real page's width, scaled down to the card (drawn that
 *  small, it zooms into the page instead). */
const PDF_W = 816;
export function PdfPage({ src, title }: { src: string; title: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(el.clientWidth / PDF_W);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <span ref={box} className="dv-pv-pdf">
      {scale > 0 && (
        <iframe
          src={`${src}#toolbar=0&navpanes=0&scrollbar=0&view=FitH`}
          title={title}
          tabIndex={-1}
          style={{ width: PDF_W, height: PDF_W * 1.4, transform: `scale(${scale})` }}
        />
      )}
    </span>
  );
}
