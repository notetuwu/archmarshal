// The sidebar's parts that list the same folder together share one request (src/drive/api/listing.ts).
// Run: npx tsx tests/drive-listing.test.ts
import { listFolder } from "../src/drive/api/listing";

let failed = 0,
  asked = 0;
const check = (name: string, ok: boolean) => {
  if (!ok) {
    failed++;
    console.log(`WRONG ${name}`);
  }
};
globalThis.fetch = (async () => {
  asked++;
  await new Promise((r) => setTimeout(r, 20));
  return new Response(JSON.stringify({ entries: [{ name: `n${asked}` }] }), { status: 200 });
}) as typeof fetch;

const [a, b] = await Promise.all([listFolder("d", "x"), listFolder("d", "x")]);
check("two at once ask once", asked === 1 && a === b);
await listFolder("d", "y");
check("another folder is asked for", asked === 2);
await new Promise((r) => setTimeout(r, 900));
const c = await listFolder("d", "x");
check("asked again later", asked === 3 && c !== a);
globalThis.fetch = (async () => new Response("{}", { status: 500 })) as typeof fetch;
await listFolder("d", "z").catch(() => {});
globalThis.fetch = (async () => new Response(JSON.stringify({ entries: [] }), { status: 200 })) as typeof fetch;
check("a failure isn't kept", (await listFolder("d", "z")).entries.length === 0);
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
