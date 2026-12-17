// What every group of Drive's routes gets (Ctx), the error a route refuses with, and the items a request names.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { driveOf } from "../store";

/** One request to /api/drive/…, as every route group gets it. `drive()`: the drive its ?drive= names. */
export interface Ctx {
  req: IncomingMessage;
  res: ServerResponse;
  q: URLSearchParams;
  m: string;
  route: string;
  local: boolean;
  body: () => Promise<any>;
  json: (status: number, b: unknown) => void;
  drive: () => ReturnType<typeof driveOf>;
}
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const items = (b: any) => (Array.isArray(b?.items) ? b.items.map(String).slice(0, 500) : []);
