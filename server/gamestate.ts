// Whether game mode holds the graphics card free (server/games.ts decides it). Apart and with nothing imported, so what
// starts models (strata.ts, local.ts) can ask without a circle.
export const gameMode: {
  on: boolean;
  name: string;
  /** "Load anyway": models may load though a game runs. */ anyway: boolean;
} = ((globalThis as any).__gameMode ||= { on: false, name: "", anyway: false });
/** No model is loaded onto the card now. */
export const cardHeld = () => gameMode.on && !gameMode.anyway;
export const heldWords = (model: string) =>
  `Game mode is on${gameMode.name ? ` (${gameMode.name})` : ""}, so ${model} isn't loaded. Choose "Load anyway" above the message box, pick an online model, or wait until the game is closed.`;
