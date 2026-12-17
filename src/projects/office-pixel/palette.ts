// The pixel office's short, muted palette: the outline, the everyday colours, wood and grey, and each room colour's
// wall, floor covering and cloth.
import type { RoomColour, RoomKind } from "../../../shared/office";

export type Kind = RoomKind | "board";
export const INK = "#2a2228",
  WHITE = "#efe6d2",
  PAPER = "#e2d4b4",
  RED = "#b4493f",
  YELLOW = "#d9a441",
  GREEN = "#5f8a4e",
  LEAF = "#47703f",
  LEAF2 = "#7ba35a",
  BLUE = "#4f7396",
  SKY = "#9dbcc4";
export const WOOD = "#9a6a45",
  WOOD_L = "#b98558",
  WOOD_D = "#74492f",
  GREY = "#8b8a8c",
  GREY_L = "#aeaca8",
  GREY_D = "#5c5b63",
  DARK = "#3b3840",
  POT = "#b0643f";

// ---- Rooms' colours: wall, its lighter and darker, the floor covering (and its darker) ----
export interface Paint {
  wall: string;
  light: string;
  dark: string;
  rug: string;
  rugD: string;
  cloth: string;
  /** The clothes that are too close to it. */ like?: string;
}
export const PAINT: Record<RoomColour | "gold", Paint> = {
  green: {
    wall: "#7f9272",
    light: "#93a584",
    dark: "#647659",
    rug: "#596e58",
    rugD: "#4d604d",
    cloth: "#6d8f5f",
    like: "#5d7a55",
  },
  violet: {
    wall: "#8c7b8e",
    light: "#a08ea1",
    dark: "#6f6073",
    rug: "#6b566d",
    rugD: "#5d4a60",
    cloth: "#8a6b93",
    like: "#8b6a8e",
  },
  blue: {
    wall: "#748a99",
    light: "#889eab",
    dark: "#5a6f7e",
    rug: "#4d6273",
    rugD: "#425565",
    cloth: "#56789a",
    like: "#54708a",
  },
  amber: {
    wall: "#b8935c",
    light: "#c9a670",
    dark: "#967546",
    rug: "#8d5f3c",
    rugD: "#7b5132",
    cloth: "#bd8a3f",
    like: "#b5764a",
  },
  rose: {
    wall: "#ad7f79",
    light: "#be948d",
    dark: "#8d645f",
    rug: "#87504f",
    rugD: "#754344",
    cloth: "#ad5f60",
    like: "#a8503f",
  },
  teal: {
    wall: "#698d89",
    light: "#7ea19c",
    dark: "#52736f",
    rug: "#416664",
    rugD: "#375857",
    cloth: "#4a8581",
    like: "#3f6f6c",
  },
  lime: { wall: "#9a9a62", light: "#acac75", dark: "#7d7d4c", rug: "#71703f", rugD: "#626135", cloth: "#8b8c48" },
  slate: {
    wall: "#85858b",
    light: "#98989d",
    dark: "#69696f",
    rug: "#595a63",
    rugD: "#4d4e57",
    cloth: "#6c7482",
    like: "#4a4a55",
  },
  gold: { wall: "#51654f", light: "#627761", dark: "#3f503f", rug: "#7a2f34", rugD: "#68272d", cloth: "#39424f" },
};
