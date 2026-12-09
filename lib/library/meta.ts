import type { Parsed } from "@/lib/library/links";

/**
 * Asks the video's host for its title, still picture and length, so the owner can paste a link and nothing else.
 * Server only. Every call goes to one of four fixed addresses (Loom, YouTube, Vimeo, Wistia) with the pasted
 * link as a question, so a pasted link can never make the server open an address of its own choosing.
 * No key and no account is needed for any of them. If the host does not answer, the video is still added:
 * it just has no picture and takes the name it was given.
 */
export type Meta = { title: string | null; thumb: string | null; seconds: number | null };

const ASK: Partial<Record<Parsed["source"], (url: string) => string>> = {
  loom: (url) => `https://www.loom.com/v1/oembed?format=json&url=${encodeURIComponent(url)}`,
  youtube: (url) => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`,
  vimeo: (url) => `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`,
  wistia: (url) => `https://fast.wistia.com/oembed?url=${encodeURIComponent(url)}`,
};

const NOTHING: Meta = { title: null, thumb: null, seconds: null };

const httpsOnly = (v: unknown): string | null => {
  if (typeof v !== "string" || v.length > 2000) return null;
  try { return new URL(v).protocol === "https:" ? v : null; } catch { return null; }
};

export async function fetchMeta(link: Parsed, timeoutMs = 4000): Promise<Meta> {
  const ask = ASK[link.source];
  if (!ask) return { ...NOTHING, thumb: link.thumb };
  try {
    const res = await fetch(ask(link.url), { cache: "no-store", signal: AbortSignal.timeout(timeoutMs), headers: { Accept: "application/json" } });
    if (!res.ok) return { ...NOTHING, thumb: link.thumb };
    const j = (await res.json()) as { title?: unknown; thumbnail_url?: unknown; duration?: unknown };
    const title = typeof j.title === "string" ? j.title.replace(/\s+/g, " ").trim().slice(0, 200) : "";
    const seconds = Number(j.duration);
    return {
      title: title || null,
      thumb: httpsOnly(j.thumbnail_url) ?? link.thumb,
      seconds: Number.isFinite(seconds) && seconds > 0 && seconds < 86400 * 2 ? Math.round(seconds) : null,
    };
  } catch {
    return { ...NOTHING, thumb: link.thumb };
  }
}

/**
 * The same for a whole pasted list, a few at a time, and never for longer than `budgetMs` in all.
 * Links that did not get asked in time come back with nothing, and are added under the name they were given.
 */
export async function fetchMetaMany(links: Parsed[], budgetMs = 20000, atOnce = 6): Promise<Meta[]> {
  const out: Meta[] = links.map((l) => ({ ...NOTHING, thumb: l.thumb }));
  const stopAt = Date.now() + budgetMs;
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= links.length) return;
      const left = stopAt - Date.now();
      if (left < 500) return;
      out[i] = await fetchMeta(links[i], Math.min(4000, left));
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, links.length) }, worker));
  return out;
}
