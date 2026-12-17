// Strata crawls: says so, and offers to start the model again.
import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { post } from "../../api";

/** Strata crawls (another program took some of the card's memory after it started): says so, and offers to start the
 *  model again, which lays it out anew on the memory that's free now. The turn that was waiting on it fails; it's
 *  sent again from the box. */
export function StrataStuck({ why }: { why: string }) {
  const { t } = useTranslation("code");
  const [state, setState] = useState<"" | "busy" | "done" | "error">(""),
    [note, setNote] = useState("");
  const restart = async () => {
    setState("busy");
    try {
      await post("/api/strata/restart", {});
      setState("done");
    } catch (e) {
      setState("error");
      setNote((e as Error).message);
    }
  };
  return (
    <div className="steps-stuck" role="alert">
      <TriangleAlert />
      <span>
        <b>{t("stepsMode.stuck.title")}</b> {why} {t("stepsMode.stuck.text")}
        {state === "error" && (
          <>
            {" "}
            <em>{note}</em>
          </>
        )}
      </span>
      <button type="button" className="btn small" disabled={state === "busy" || state === "done"} onClick={restart}>
        {state === "busy"
          ? t("stepsMode.stuck.busy")
          : state === "done"
            ? t("stepsMode.stuck.done")
            : t("stepsMode.stuck.restart")}
      </button>
    </div>
  );
}
