// The status bar's item for suggestions as you type (inlineAi.ts): that they're off, that one is being asked for,
// or why the last one didn't come. A click switches them on or off; with no model picked yet it opens the settings.
import { LoaderCircle, Lock, Sparkles, TriangleAlert } from "lucide-react";
import { keysOf, label, run } from "../../commands";
import { setSuggest, useSuggest } from "./inlineAi-store";

/** `kept`: the file in front is kept from the model, so nothing is asked for it. */
export function AiStatus({ kept, say }: { kept?: boolean; say?: (text: string) => void }) {
  const { settings: s, loaded, asking, error } = useSuggest();
  if (!loaded) return null;
  const model = s.model.slice(s.model.indexOf("::") + 2), key = keysOf("editor.aiSuggest")[0];
  const now = key ? ` ${label(key)} asks for one right now.` : "";
  const flip = () => {
    if (!s.on && !s.model) { run("settings.editor"); return; }
    void setSuggest({ on: !s.on }).then((err) => { if (err) say?.(`Suggestions couldn't be switched ${s.on ? "off" : "on"}: ${err}`); });
  };
  // (Asked for by hand while they're off. While they're on, only the icon turns, so the bar doesn't jump at every pause.)
  if (asking && !s.on) return <span className="cs-status-lsp cs-status-ai" title={`Asking ${model || "the model"} what comes next. Typing on drops it.`}><LoaderCircle className="spin" />Suggesting…</span>;
  if (!s.on) return <button type="button" className="cs-status-btn cs-status-ai" onClick={flip} title={s.model ? `Suggestions from ${model} as you type are off. Click to switch them on.${now}` : "Suggestions from a model as you type are off. Click to pick a model for them in the settings."}><Sparkles />Suggestions off</button>;
  if (kept) return <span className="cs-status-lsp cs-status-ai" title="This file is kept from the model (the project's settings): nothing of it is sent, so no suggestions come in it."><Lock />No suggestions here</span>;
  if (asking) return <button type="button" className="cs-status-btn cs-status-ai on" onClick={flip} aria-label="A suggestion is being asked for" title={`Asking ${model || "the model"} what comes next. Typing on drops it. Click to switch suggestions off.`}><LoaderCircle className="spin" /></button>;
  if (error) return <button type="button" className="cs-status-btn cs-status-ai warn" onClick={() => run("settings.editor")} title={`The last suggestion didn't come: ${error} Click to open the settings.`}><TriangleAlert />No suggestion</button>;
  return <button type="button" className="cs-status-btn cs-status-ai on" onClick={flip} aria-label="Suggestions as you type are on" title={`${model} suggests what comes next as you type: Tab takes it, Escape drops it, Ctrl+Right takes a word.${now} Click to switch suggestions off.`}><Sparkles /></button>;
}
