// The row of tools under the message box: attach, voice, conversation mode, the model and its thinking, the
// context ring, the helpers' pill, improving what's typed, what the chat does, and Send.
import { useTranslation } from "react-i18next";
import { Paperclip, SquareSlash, TriangleAlert } from "lucide-react";
import { ContextRing } from "../ContextRing";
import { HelpersPill } from "../code/Helpers";
import { ModelMenu } from "../ModelMenu";
import { PlusMenu } from "../phone/Plus";
import { ThinkingPick } from "../Thinking";
import type { ChatCtx } from "./useChat";
import { DoesMenu } from "./DoesMenu";
import { SendButton } from "./SendButton";

export function ComposerTools({ c }: { c: ChatCtx }) {
  const { t } = useTranslation("chat");
  const { phone, attach, talk, voice, side, models, model, onModel, onOpenSettings, picked, code, ring } = c;
  const { busy, squeezing, ringOpen, setRingOpen, squeeze, helpers, title, text, sharp, slash, box } = c;
  return (
    <div className="cp-tools">
      {phone ? (
        <PlusMenu onFiles={attach} />
      ) : (
        <label className="cp-tool" title={t("attach.tip")}>
          <Paperclip />
          <input
            type="file"
            multiple
            hidden
            accept="image/*,text/*,.md,.csv,.json,.yaml,.yml,.xml,.ics,.log"
            onChange={(e) => {
              attach([...(e.target.files || [])]);
              e.target.value = "";
            }}
          />
        </label>
      )}
      {!side && !phone && (
        <button
          type="button"
          className={`cp-tool cp-slash${slash.open ? " open" : ""}`}
          title={t("slash.tip")}
          aria-expanded={slash.open}
          disabled={!!voice.preview || sharp.busy}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            slash.toggle();
            box.current?.focus();
          }}
        >
          <SquareSlash />
        </button>
      )}
      {talk.mic || voice.button}
      {!side && talk.button}
      {/* Who answers: the model and, beside it, how much it thinks. */}
      {models.models.length ? (
        <div className="cp-group">
          <ModelMenu models={models} value={model} onChange={onModel} onOpenSettings={onOpenSettings} />
          <ThinkingPick
            model={talk.on ? talk.by : picked}
            code={code.on && !talk.on}
            talk={talk.on ? talk.thinking : undefined}
          />
        </div>
      ) : (
        <button type="button" className="cp-tool" onClick={() => onOpenSettings()}>
          <TriangleAlert /> {t("box.noModels")}
        </button>
      )}
      {ring && ring.used > 0 && (
        <ContextRing
          context={ring}
          busy={busy}
          squeezing={squeezing}
          open={ringOpen}
          onOpen={setRingOpen}
          onCompact={() => void squeeze()}
        />
      )}
      <HelpersPill
        helpers={helpers}
        title={title.current}
        model={model}
        context={ring}
        modelName={(id) => models.models.find((x) => x.id === id)?.name || ""}
      />
      {text.trim() && sharp.button}
      <span className="cp-tools-fill" />
      {/* What it does, and what it may do unasked. Deep research goes with the next message, whatever it does. */}
      <DoesMenu c={c} />
      {/* One button: while it works and there's nothing to send, it stops; as soon as something is written (or an
        answer picked), it sends that. */}
      <SendButton c={c} />
    </div>
  );
}
