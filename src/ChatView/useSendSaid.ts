// Send while voice input still records: the recording ends first, and what's sent is what was typed with all that was
// said. (It used to send without what was being said, and went on listening.)
import { useEffect, useState } from "react";
import type { C6 } from "./ctx";

export function useSendSaid(c: C6) {
  const { voice, talk, send } = c;
  const [wanted, setWanted] = useState(false);
  /** Voice input is on, or is turning the last words into text. (In conversation mode the microphone is the mode's.) */
  const dictating = !talk.on && voice.state !== "idle";
  /** Send, as the button and the form do. */
  const submit = () => {
    if (!dictating) return void send();
    setWanted(true);
    if (voice.state !== "wrapping") voice.stop("send");
  };
  // (Once its text is in the box: `send` is this drawing's, which has it.)
  useEffect(() => {
    if (!wanted || dictating) return;
    setWanted(false);
    void send();
  }, [wanted, dictating]); // eslint-disable-line react-hooks/exhaustive-deps
  return { dictating, submit };
}
