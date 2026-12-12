// Settings → Code editor → Source control: whether the cursor's line says who last changed it (blame, ../ext/blame.ts),
// and which model reviews the changes before a commit (Review changes in Source control, ../GitPanels.tsx). Kept in the
// browser (../git-prefs.ts), saved as they're changed.
import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import type { ModelList } from "../../../shared/types";
import { api } from "../../api";
import { setGitPrefs, useGitPrefs } from "../git-prefs";
import { ModelPick } from "./AiSettings";
import "../css/inlineai.css";

export function GitSettings({ defaultModel }: { defaultModel: string }) {
  const p = useGitPrefs();
  const [models, setModels] = useState<ModelList | null>(null);
  const [failed, setFailed] = useState("");
  useEffect(() => { api<ModelList>("/api/models").then(setModels, (e) => setFailed((e as Error).message)); }, []);
  const id = p.reviewModel || defaultModel;
  const picked = models?.models.find((m) => m.id === id);
  const name = id.slice(id.indexOf("::") + 2);
  const fallback = defaultModel ? `As a new chat (${models?.models.find((m) => m.id === defaultModel)?.name || defaultModel.slice(defaultModel.indexOf("::") + 2)})` : "As a new chat";
  return (
    <div className="box ai-set">
      <label className="check" title="As GitLens does: after the end of the line the cursor is on, who changed it last, how long ago, and the commit's first line. Pointing at it shows the whole message; a click shows the commit in Source control's history."><input type="checkbox" checked={p.blame} onChange={(e) => setGitPrefs({ blame: e.target.checked })} /> Show who last changed the cursor's line (blame)</label>
      <span className="muted small">A quiet note after the line: the author, how long ago, and the commit's first line; "Not committed yet" for a line that isn't. "Toggle blame" in the command palette does the same.</span>
      <div className="ai-set-rows">
        <div className="ai-set-row">
          <span>Review changes with</span>
          <ModelPick models={models} failed={failed} value={p.reviewModel} onChange={(reviewModel) => setGitPrefs({ reviewModel })} none={fallback} what="reviews"
            about="The model that reviews the changes before a commit (Review changes, in Source control). A strong model finds more; it reads the whole diff each time." />
        </div>
      </div>
      {!id && <span className="ai-set-warn"><TriangleAlert />Pick a model: new chats have none set to start with, so a review has nothing to ask.</span>}
      {id && models && !picked && <span className="ai-set-warn"><TriangleAlert />{name} isn't among the models that answer right now. Reviews work once it's back, or pick another.</span>}
      {picked && !picked.local && picked.providerId !== "claude-code" && <span className="ai-set-warn"><TriangleAlert />{picked.name} runs over the internet: the changes go to {picked.provider} each time you review them.</span>}
      {picked?.providerId === "claude-code" && <span className="ai-set-warn"><TriangleAlert />{picked.name} runs over the internet through Claude Code: each review sends the changes, takes a while and counts against your Claude plan.</span>}
      {picked?.starts && <span className="ai-set-warn"><TriangleAlert />Strata isn't running {picked.name} right now: a review starts it, which takes a while and replaces the model it runs.</span>}
      <span className="muted small">A review reads what Commit would take (what's staged, or every change when nothing is) and lists what looks wrong, each with its file and line. Files kept from the model (a project's settings) are never sent; a very big diff is cut, and the review says what was left out.</span>
    </div>
  );
}
