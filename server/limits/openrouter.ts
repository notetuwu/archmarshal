// An OpenRouter key's credit: what was spent and the cap, when one is set.

/** The key's credit: spent, and the cap when one is set (in US dollars). */
export async function openrouter(
  key: string,
): Promise<{ used: number; cap: number | null; left: number | null; freeTier: boolean } | { note: string }> {
  try {
    const res = await fetch("https://openrouter.ai/api/v1/key", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return { note: res.status === 401 ? "The key was refused." : `OpenRouter answered ${res.status}.` };
    const d = ((await res.json()) as any).data || {};
    return {
      used: Number(d.usage) || 0,
      cap: typeof d.limit === "number" ? d.limit : null,
      left: typeof d.limit_remaining === "number" ? d.limit_remaining : null,
      freeTier: d.is_free_tier === true,
    };
  } catch {
    return { note: "OpenRouter couldn't be reached." };
  }
}
