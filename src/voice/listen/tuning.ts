// The listener's numbers: frames, margins, and how long a maybe or a quiet spell lasts.
import { RATE } from "../mic";

export const FRAME = RATE / 50,
  KEEP = 25,
  SEND_FRAMES = 12,
  MOST_FRAMES = 50 * 90;
/** How loud talk must be above the room (as a factor of its level), and the least it must be anyway. */
export const MARGIN = 3.2,
  MARGIN_STRICT = 4.5,
  LEAST = 0.0012;
/** Voiced: the frame's autocorrelation at some pitch lag reaches this (the plain rule, while the model isn't there). */
export const VOICED = 0.5;
/** The voice activity model's word on a piece: speech from this on; still talk (for the end of it) from this on. */
export const SPEECH = 0.5,
  STILL = 0.3;
/** A maybe ends (nothing) after this many quiet frames; one that goes on this long is talk without words. */
export const MAYBE_QUIET = 20,
  SURE_FRAMES = 60;
/** A maybe with this many frames of speech (by the model) is heard out when it ends, not dropped. */
export const SHORT_SPEECH = 8;
