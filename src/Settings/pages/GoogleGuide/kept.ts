// Where the Google guide remembers the way chosen (guided or quick) and the step it was on, in this browser.
export const STEP_KEY = "archmarshal-google-step",
  MODE_KEY = "archmarshal-google-mode";
export const kept = (key: string) => {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
};
export const keep = (key: string, value: string) => {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* private window */
  }
};
