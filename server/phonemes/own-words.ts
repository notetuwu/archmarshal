// Words of the app's own that the dictionaries lack or get wrong, and how Kokoro should say them. Data only.

/** How words the dictionaries lack or get wrong are said, the app's own first: either other words that the
 *  dictionaries have ("read me"), or phonemes, [British, American] (Misaki's: ˈ before the stressed vowel, A I O Q W Y
 *  for the vowels of "day", "high", American "go", British "go", "how", "boy"). Looked up as written, then in any case;
 *  "Archmarshal's" and "Qwens" are made from them. Checked by ear (the recogniser) and by what the network guessed. */
export const OWN_WORDS: Record<string, string | [string, string]> = {
  Archmarshal: ["ˌɑːʧmˈɑːʃᵊl", "ˌɑɹʧmˈɑɹʃᵊl"],
  Qwen: ["kwˈɛn", "kwˈɛn"],
  Lindau: ["lˈɪndW", "lˈɪndW"],
  Ollama: ["ɒlˈɑːmə", "ɑlˈɑmə"],
  Kokoro: ["kəkˈɔːɹQ", "kəkˈɔɹO"],
  Gmail: "G mail",
  GitHub: "git hub",
  JSON: ["ʤˈAsən", "ʤˈAsən"],
  JavaScript: "java script",
  localhost: "local host",
  README: "read me",
  npm: "N P M",
  ONNX: ["ˈɒnᵊks", "ˈɑnᵊks"],
  Ctrl: "control",
  Kubernetes: ["kˌuːbənˈɛtiːz", "kˌubəɹnˈɛTiz"],
  Vite: ["vˈiːt", "vˈit"],
  nginx: "engine X",
  macOS: "mac O S",
};
