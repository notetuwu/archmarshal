// Reading aloud's second voice engine: Kokoro (hexgrad/Kokoro-82M v1.0, Apache-2.0), the more natural voice, English
// only, with British and American voices of its own. Run as Supertonic is (server/speech/): onnxruntime-node on four
// of the processor's cores, in a thread that stays loaded between sentences. Kokoro reads phonemes, not letters: each
// sentence is turned into them here first (server/phonemes/, Misaki's dictionaries and its small network).
//
// All of it is one download into data/voice/kokoro/, each file from a fixed revision: the model (the full-precision
// ONNX export of onnx-community, which keeps up six times faster than it speaks here; its 8-bit build was three times
// slower), the voices offered, Misaki's British and American dictionaries (github.com, hexgrad/misaki) and its
// networks for words they lack. Nothing is sent anywhere once it's here.
import fs from "node:fs";
import { KOKORO_DIR } from "./files";
import { letGoKokoro } from "./thread";

export type { Accent } from "./files";
export {
  fetchKokoro,
  isKokoroVoice,
  KOKORO_DEFAULT,
  KOKORO_DIR,
  KOKORO_SIZE,
  KOKORO_VOICES,
  kokoroHere,
} from "./files";
export { kokoroTokens } from "./tokens";
export { kokoroBusy, kokoroSay, letGoKokoro } from "./thread";

export function removeKokoro() {
  letGoKokoro();
  fs.rmSync(KOKORO_DIR, { recursive: true, force: true });
}
