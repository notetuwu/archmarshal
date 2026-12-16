// Settings → Map data (src/MapsSettings.tsx, server/maps/): map data of the whole planet on a folder of the person's (a
// big hard drive), for the trip planner and the map app to use without the internet.
//
// - The street map, OpenStreetMap's raw data and search are downloaded whole (one file each, 60 to 140 GB).
// - The height map (Mapterhorn, 9.9 TB in full) isn't: its tiles are fetched as the map shows them and kept, and an
//   area can be saved ahead of time for when there's no internet.
// - Routing and timetables are made here from the raw data, later.

/** The pieces downloaded whole, in the order they're listed. */
export type MapPiece = "tiles" | "osm" | "search";
export const MAP_PIECES: MapPiece[] = ["tiles", "osm", "search"];

export interface MapHave { version: string; bytes: number; at: number }

export interface MapPieceState {
  id: MapPiece;
  /** Roughly how big (bytes), until the real size is known. */
  about: number;
  have: MapHave | null;
  /** Waiting in the queue, or under way (`job`). */
  queued: boolean;
  /** Bytes of it already here as a partial file. */
  partial: number;
}

/** An area whose height map is kept for offline use. */
export interface MapArea {
  id: string; name: string;
  /** West, south, east, north, in degrees. */
  bounds: [number, number, number, number];
  /** Up to which zoom (Mapterhorn has up to 18 where a country's laser survey is open). */
  maxZoom: number;
  tiles: number; bytes: number;
  /** Tiles still to get (0: all here). */
  left: number;
  at: number;
}

export interface MapJob {
  /** A piece, or an area of the height map. */
  piece?: MapPiece; area?: string;
  /** looking (what's needed), downloading, checking (the checksum), unpacking, waiting (for the night, or to try
   *  again), error. */
  phase: "looking" | "downloading" | "checking" | "unpacking" | "waiting" | "error";
  done: number; total: number; rate: number;
  /** Why it waits, or what went wrong. */
  note: string;
  /** When it goes on by itself (waiting). */
  until?: number;
}

export interface MapsState {
  /** The folder the map data goes to (null: not chosen yet). */
  folder: string | null;
  /** Free bytes on its disk, and the disk's size (null: unknown). */
  free: number | null; disk: number | null;
  /** The speed limit of background downloads, MB a second (0: none). */
  rate: number;
  /** Only download between these hours (0–23, this computer's time), when on. */
  night: { on: boolean; from: number; to: number };
  /** Paused by the person: nothing downloads in the background. */
  paused: boolean;
  pieces: MapPieceState[];
  /** The height map: tiles kept so far (counted when asked), and the areas saved for offline. */
  terrain: { tiles: number; bytes: number; areas: MapArea[] };
  job: MapJob | null;
  /** Where the map data is served, for the trip planner and the map app. */
  urls: { tiles: string; terrain: string };
}
