// The chips above a chat's message box: the one that follows the editor (switched off and on with a click), and the
// ones added on purpose (a click opens the file at its lines, the cross takes it away).
import type { Dispatch, SetStateAction } from "react";
import i18n from "i18next";
import { Eye, EyeOff, FileCode, X } from "lucide-react";
import { baseName } from "../files";
import { keysOf, label } from "../../commands";
import { keyOf, linesOf, refWords, type Ref } from "./refs";

export function RefChips({
  auto,
  off,
  setOff,
  pinned,
  setPinned,
  goTo,
}: {
  auto: Ref | null;
  off: boolean;
  setOff: Dispatch<SetStateAction<boolean>>;
  pinned: Ref[];
  setPinned: Dispatch<SetStateAction<Ref[]>>;
  goTo: (r: Ref) => void;
}) {
  const k = keysOf("chat.addRef")[0];
  return (
    <>
      {auto && (
        <button
          type="button"
          className={`cp-file ref auto${off ? " off" : ""}`}
          aria-pressed={!off}
          onClick={() => setOff((x) => !x)}
          title={
            off
              ? i18n.t("code:chatRef.autoOffTip", { ref: refWords(auto) })
              : `${i18n.t("code:chatRef.autoOnTip", { ref: refWords(auto) })}${k ? `\n${i18n.t("code:chatRef.pinTip", { key: label(k) })}` : ""}`
          }
        >
          <FileCode />
          <span className="cp-ref-name">{baseName(auto.path)}</span>
          {auto.from && <small>:{linesOf(auto)}</small>}
          <span className="cp-ref-eye">{off ? <EyeOff /> : <Eye />}</span>
        </button>
      )}
      {pinned.map((r) => (
        <span
          key={keyOf(r)}
          className="cp-file ref"
          role="button"
          tabIndex={0}
          title={i18n.t("code:chatRef.pinnedTip", { ref: refWords(r) })}
          onClick={() => goTo(r)}
          onKeyDown={(e) => {
            if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
              e.preventDefault();
              goTo(r);
            }
          }}
        >
          <FileCode />
          <span className="cp-ref-name">{baseName(r.path)}</span>
          {r.from && <small>:{linesOf(r)}</small>}
          <button
            type="button"
            title={i18n.t("common:actions.remove")}
            onClick={(e) => {
              e.stopPropagation();
              setPinned((now) => now.filter((x) => x !== r));
            }}
          >
            <X />
          </button>
        </span>
      ))}
    </>
  );
}
