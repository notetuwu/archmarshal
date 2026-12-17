// Reading a manifest from an app, with anything missing or odd dropped.
import { PROTOCOL, type Manifest, type ToolSpec } from "./manifest";
/** A manifest as read from an app, with anything missing or odd dropped (null: not a manifest). */
export function cleanManifest(m: any): Manifest | null {
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  if (
    !m ||
    typeof m !== "object" ||
    Number(m.protocol) !== PROTOCOL ||
    !/^[a-z][a-z0-9_]{0,23}$/.test(str(m.id, 30)) ||
    !str(m.name, 40)
  )
    return null;
  const tools: ToolSpec[] = (Array.isArray(m.tools) ? m.tools : [])
    .filter((t: any) => /^[a-z][a-z0-9_]{0,39}$/.test(str(t?.name, 50)) && str(t?.description, 2000))
    .slice(0, 40)
    .map((t: any) => ({
      name: str(t.name, 50),
      description: str(t.description, 2000),
      ...(str(t.label, 60) ? { label: str(t.label, 60) } : {}),
      parameters: t.parameters && typeof t.parameters === "object" ? t.parameters : { type: "object", properties: {} },
      ...(t.hidden === true ? { hidden: true } : {}),
      ...(str(t.saying, 120) ? { saying: str(t.saying, 120) } : {}),
    }));
  return {
    protocol: 1,
    id: str(m.id, 30),
    name: str(m.name, 40),
    description: str(m.description, 300),
    tools,
    ...(str(m.version, 30) ? { version: str(m.version, 30) } : {}),
    ...(str(m.icon, 20) ? { icon: str(m.icon, 20) } : {}),
    ...(/^\/[^\s]*$/.test(str(m.page, 200)) ? { page: str(m.page, 200) } : {}),
    ...(str(m.guide, 1500) ? { guide: str(m.guide, 1500) } : {}),
    examples: (Array.isArray(m.examples) ? m.examples : [])
      .map((e: unknown) => str(e, 200))
      .filter(Boolean)
      .slice(0, 4),
    wants: (Array.isArray(m.wants) ? m.wants : []).filter(
      (w: unknown) => w === "models" || w === "gmail" || w === "drive" || w === "cloud",
    ),
    ...(m.restart === true ? { restart: true } : {}),
    ...(str(m.launch?.command, 1000) && str(m.launch?.cwd, 500)
      ? { launch: { cwd: str(m.launch.cwd, 500), command: str(m.launch.command, 1000) } }
      : {}),
  };
}
