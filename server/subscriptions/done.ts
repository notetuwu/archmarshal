// Who was unsubscribed from, and when and how: kept in data/unsubscribed.json, so a sender still writing shows up.
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../store";

const FILE = path.join(DATA, "unsubscribed.json");
export type Done = Record<string, { at: string; how: string }>;
export const readDone = (): Done => {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8")) || {};
  } catch {
    return {};
  }
};
export function markDone(account: string, address: string, how: string) {
  const all = readDone();
  all[`${account}|${address}`] = { at: new Date().toISOString(), how };
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(all, null, 2));
}
