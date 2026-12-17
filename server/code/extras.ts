// The code view's extra endpoints, each a file of its own beside this one, loaded when first asked for:
//   /api/code/x/<name>[/…]  →  server/code/<file>.ts, its `handle(method, rest, query, body, reply)`
// `rest` is what follows the name ("" or "/…"). A handler answers through `reply(status, body)` and says true when
// it took the request.
type Reply = (status: number, body: unknown) => void;
type Handle = (
  method: string,
  rest: string,
  query: URLSearchParams,
  body: any,
  reply: Reply,
) => Promise<boolean> | boolean;

const PARTS: Record<string, () => Promise<{ handle: Handle }>> = {
  search: () => import("./search"),
  todos: () => import("./todos"),
  problems: () => import("./problems"),
  stats: () => import("./stats"),
  complete: () => import("./complete"),
  snippets: () => import("./snippets"),
  gitdo: () => import("./gitdo"),
  move: () => import("./move"),
  format: () => import("./format"),
  ask: () => import("./ask"),
};

export async function handleExtras(
  method: string,
  p: string,
  query: URLSearchParams,
  body: any,
  reply: Reply,
): Promise<boolean> {
  const m = /^\/api\/code\/x\/([a-z]+)(\/.*)?$/.exec(p);
  const load = m && PARTS[m[1]];
  if (!m || !load) return false;
  let part: { handle: Handle };
  try {
    part = await load();
  } catch (e) {
    reply(404, { error: `That part isn't there: ${(e as Error).message}` });
    return true;
  }
  try {
    if (await part.handle(method, m[2] || "", query, body, reply)) return true;
  } catch (e) {
    reply((e as { status?: number }).status || 500, { error: (e as Error).message });
    return true;
  }
  return false;
}
