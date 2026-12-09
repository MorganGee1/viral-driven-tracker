/**
 * Turns a pasted video link into something the library can play.
 *
 * Nothing here talks to the network or the database, so it runs the same on the server and in a test.
 * A film is never copied: the library keeps the link, and the page plays it from where it is hosted.
 * Loom is the one the library is built around. YouTube, Vimeo, Google Drive and Wistia links play too,
 * as does a plain video file address. Any other link is kept and opens in a new tab.
 */

export type Source = "loom" | "youtube" | "vimeo" | "drive" | "wistia" | "file" | "link";

export const SOURCE_NAME: Record<Source, string> = {
  loom: "Loom", youtube: "YouTube", vimeo: "Vimeo", drive: "Google Drive", wistia: "Wistia", file: "Video file", link: "Link",
};

export type Parsed = {
  source: Source;
  /** The link, tidied: tracking bits dropped, always https. This is what gets stored. */
  url: string;
  /** What the player frame loads. Empty for a video file (it uses a video tag) and for a plain link. */
  embed: string | null;
  /** A still picture that can be worked out from the link alone. Loom and Vimeo need asking for (lib/library/meta.ts). */
  thumb: string | null;
};

const ID = {
  youtube: /^[A-Za-z0-9_-]{11}$/,
  loom: /^[a-f0-9]{32}$/i,
  vimeo: /^\d{6,12}$/,
  vimeoHash: /^[a-f0-9]{6,16}$/i,
  drive: /^[A-Za-z0-9_-]{20,80}$/,
  wistia: /^[a-z0-9]{8,14}$/i,
  list: /^[A-Za-z0-9_-]{12,64}$/,
};

const host = (u: URL) => u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");

/** "1h2m3s", "90", "1:30" style start times, in seconds. 0 when there is none. */
function startSeconds(raw: string | null): number {
  if (!raw) return 0;
  if (/^\d+$/.test(raw)) return Math.min(Number(raw), 86400);
  const m = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!m || !m[0]) return 0;
  return Math.min((Number(m[1] ?? 0) * 3600) + (Number(m[2] ?? 0) * 60) + Number(m[3] ?? 0), 86400);
}

/** The first thing in a piece of text that looks like a web address, or null. */
export function findUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s<>"']+/i) ?? text.match(/\b(?:www\.)?(?:loom\.com|youtube\.com|youtu\.be|vimeo\.com|drive\.google\.com)\/[^\s<>"']+/i);
  if (!m) return null;
  // a link pasted inside brackets or at the end of a sentence drags the closing mark along
  return m[0].replace(/[)\].,;]+$/, "");
}

/** Reads a pasted link. Null when it is not a web address at all. */
export function parseLink(raw: string): Parsed | null {
  let text = raw.trim();
  if (!text || text.length > 2000) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text}`;
  let u: URL;
  try { u = new URL(text); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (!u.hostname.includes(".") || u.username || u.password) return null;
  u.protocol = "https:";
  const h = host(u);
  const parts = u.pathname.split("/").filter(Boolean);

  // ---- Loom: loom.com/share/<id>, loom.com/embed/<id>
  if (h === "loom.com") {
    const at = parts.findIndex((p) => p === "share" || p === "embed");
    // the id is the last 32 characters: newer links put the title in front of it ("my-video-<id>")
    const id = at >= 0 ? (parts[at + 1] ?? "").slice(-32) : "";
    if (ID.loom.test(id)) {
      const start = startSeconds(u.searchParams.get("t"));
      // the player without Loom's own top bar, name and share button: just the film
      const quiet = "hide_owner=true&hide_share=true&hide_title=true&hideEmbedTopBar=true";
      return {
        source: "loom",
        url: `https://www.loom.com/share/${id}${start ? `?t=${start}` : ""}`,
        embed: `https://www.loom.com/embed/${id}?${quiet}${start ? `&t=${start}` : ""}`,
        thumb: null,
      };
    }
  }

  // ---- YouTube: watch?v=, youtu.be/, /shorts/, /embed/, /live/, and whole playlists
  if (h === "youtube.com" || h === "youtube-nocookie.com" || h === "youtu.be") {
    let id = "";
    if (h === "youtu.be") id = parts[0] ?? "";
    else if (parts[0] === "watch") id = u.searchParams.get("v") ?? "";
    else if (["embed", "shorts", "live", "v"].includes(parts[0] ?? "")) id = parts[1] ?? "";
    const start = startSeconds(u.searchParams.get("t") ?? u.searchParams.get("start"));
    if (ID.youtube.test(id)) {
      return {
        source: "youtube",
        url: `https://www.youtube.com/watch?v=${id}${start ? `&t=${start}s` : ""}`,
        embed: `https://www.youtube-nocookie.com/embed/${id}?rel=0${start ? `&start=${start}` : ""}`,
        thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      };
    }
    const list = u.searchParams.get("list") ?? "";
    if (ID.list.test(list)) {
      return { source: "youtube", url: `https://www.youtube.com/playlist?list=${list}`, embed: `https://www.youtube-nocookie.com/embed/videoseries?list=${list}&rel=0`, thumb: null };
    }
  }

  // ---- Vimeo: vimeo.com/<id>, vimeo.com/<id>/<hash> (unlisted), player.vimeo.com/video/<id>?h=<hash>
  if (h === "vimeo.com" || h === "player.vimeo.com") {
    const at = parts.findIndex((p) => ID.vimeo.test(p));
    if (at >= 0) {
      const id = parts[at];
      const next = parts[at + 1] ?? "";
      const hash = ID.vimeoHash.test(next) ? next : ID.vimeoHash.test(u.searchParams.get("h") ?? "") ? (u.searchParams.get("h") as string) : "";
      return {
        source: "vimeo",
        url: `https://vimeo.com/${id}${hash ? `/${hash}` : ""}`,
        embed: `https://player.vimeo.com/video/${id}${hash ? `?h=${hash}` : ""}`,
        thumb: null,
      };
    }
  }

  // ---- Google Drive: /file/d/<id>/view, open?id=<id>, uc?id=<id>
  if (h === "drive.google.com" || h === "docs.google.com") {
    const at = parts.indexOf("d");
    const id = parts[0] === "file" && at >= 0 ? parts[at + 1] ?? "" : u.searchParams.get("id") ?? "";
    if (ID.drive.test(id) && parts[0] !== "drive") {
      return {
        source: "drive",
        url: `https://drive.google.com/file/d/${id}/view`,
        embed: `https://drive.google.com/file/d/${id}/preview`,
        thumb: `https://drive.google.com/thumbnail?id=${id}&sz=w640`,
      };
    }
  }

  // ---- Wistia: <account>.wistia.com/medias/<id>, fast.wistia.net/embed/iframe/<id>
  if (h.endsWith("wistia.com") || h.endsWith("wistia.net")) {
    const at = parts.findIndex((p) => p === "medias" || p === "iframe");
    const id = at >= 0 ? parts[at + 1] ?? "" : "";
    if (ID.wistia.test(id)) {
      return { source: "wistia", url: `https://fast.wistia.net/embed/iframe/${id}`, embed: `https://fast.wistia.net/embed/iframe/${id}`, thumb: null };
    }
  }

  // ---- a video file on its own address
  if (/\.(mp4|m4v|webm|mov)$/i.test(u.pathname)) {
    return { source: "file", url: u.toString(), embed: null, thumb: null };
  }

  // ---- anything else is kept as a link that opens in a new tab
  return { source: "link", url: u.toString(), embed: null, thumb: null };
}

export type BulkLine = { line: number; title: string; link: Parsed };
export type BulkResult = { rows: BulkLine[]; skipped: number[] };

/**
 * Reads a pasted list, one video per line. A line is a link on its own, or a title and a link in either
 * order with anything between them ("Module 1 | https://…", a tab from a sheet, " - "). Lines with no link
 * are reported back by number. Empty lines are ignored.
 */
export function parseBulk(text: string): BulkResult {
  const rows: BulkLine[] = [];
  const skipped: number[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;
    const found = findUrl(raw);
    const link = found ? parseLink(found) : null;
    if (!found || !link) { skipped.push(i + 1); continue; }
    const rest = raw.replace(found, " ")
      .replace(/^[\s|,;:–—-]+|[\s|,;:–—-]+$/g, "")
      .replace(/\s+/g, " ").trim().slice(0, 200);
    // what is left after the link is only a title if it has a letter or a number in it ("( )." is not one)
    const title = /[\p{L}\p{N}]/u.test(rest) ? rest : "";
    rows.push({ line: i + 1, title, link });
  }
  return { rows, skipped };
}

/** "4 min", "1 h 12 min", "45 sec". Empty when the length is not known. */
export function runtime(seconds: number | null | undefined): string {
  if (!seconds || seconds < 1) return "";
  if (seconds < 60) return `${Math.round(seconds)} sec`;
  const min = Math.round(seconds / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** Puts titles in the order a person would: "Module 2" before "Module 10". */
export function byTitle<T extends { title: string }>(list: T[]): T[] {
  const c = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  return [...list].sort((a, b) => c.compare(a.title, b.title));
}
