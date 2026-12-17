// The portal's API: each group of routes is asked in turn, in this order (an earlier one may answer first), and
// what none answers is "Not found".
import { appRoutes } from "./app-routes";
import { chatRoutes } from "./chat-routes";
import { codeRoutes } from "./code-routes";
import { googleRoutes } from "./google-routes";
import { mailActions } from "./mail-actions";
import { mailRoutes } from "./mail-routes";
import { type Req, type Res, type Routes, json } from "./respond";
import { serviceRoutes } from "./service-routes";
import { settingsRoutes } from "./settings-routes";
import { shareRoutes } from "./share-routes";

const GROUPS: Routes[] = [
  shareRoutes,
  googleRoutes,
  mailRoutes,
  mailActions,
  serviceRoutes,
  codeRoutes,
  settingsRoutes,
  appRoutes,
  chatRoutes,
];

export async function api(req: Req, res: Res, url: URL) {
  for (const routes of GROUPS) if (await routes(req, res, url)) return;
  json(res, 404, { error: "Not found" });
}
