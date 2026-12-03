// YouTube : flux officiel d'une chaîne (RSS, sans clé) et page publique de la chaîne pour trouver son identifiant.
// Le flux donne les 15 dernières vidéos avec titre, date, miniature et nombre de vues.
import type { CollectedVideo } from "../db.js";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const HEADERS = { "User-Agent": UA, "Accept-Language": "fr", Cookie: "SOCS=CAI; CONSENT=YES+1" };

export type YouTubeChannel = { channelId: string; handle: string; title: string; avatarUrl: string | null; followers: number | null };

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

/** Accepte un lien de chaîne, un @pseudo ou un identifiant UC… */
export function parseYouTubeInput(input: string): { channelId?: string; handle?: string } | null {
  const s = input.trim();
  const id = s.match(/(UC[\w-]{22})/);
  if (id) return { channelId: id[1] };
  const m = s.match(/youtube\.com\/(?:c\/|user\/)?@?([\w.-]+)/i) ?? s.match(/^(?:yt:|youtube:)?@?([\w.-]+)$/i);
  return m ? { handle: m[1] } : null;
}

export async function resolveYouTubeChannel(input: string): Promise<YouTubeChannel> {
  const parsed = parseYouTubeInput(input);
  if (!parsed) throw new Error("Lien ou pseudo YouTube illisible");
  const url = parsed.channelId ? `https://www.youtube.com/channel/${parsed.channelId}` : `https://www.youtube.com/@${parsed.handle}`;
  const r = await fetch(url, { headers: HEADERS });
  if (!r.ok) throw new Error(`YouTube a répondu ${r.status} pour ${url}`);
  const html = await r.text();
  const channelId = html.match(/"externalId":"(UC[\w-]{22})"/)?.[1] ?? parsed.channelId;
  if (!channelId) throw new Error("Chaîne YouTube introuvable : " + input);
  const title = decode(html.match(/<meta property="og:title" content="([^"]*)"/)?.[1] ?? parsed.handle ?? channelId);
  const avatarUrl = html.match(/<meta property="og:image" content="([^"]*)"/)?.[1] ?? null;
  const handle = (html.match(/"canonicalBaseUrl":"\/@([\w.-]+)"/)?.[1] ?? parsed.handle ?? channelId).toLowerCase();
  return { channelId, handle, title, avatarUrl, followers: null };
}

/** Dernières vidéos d'une chaîne, par son flux officiel. */
export async function fetchYouTubeFeed(channelId: string, handle: string, title?: string | null): Promise<CollectedVideo[]> {
  const r = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`, { headers: { "User-Agent": UA } });
  if (!r.ok) throw new Error(`Flux YouTube : ${r.status}`);
  const xml = await r.text();
  const out: CollectedVideo[] = [];
  for (const entry of xml.split("<entry>").slice(1)) {
    const id = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1];
    if (!id) continue;
    const name = decode(entry.match(/<title>([^<]*)<\/title>/)?.[1] ?? "");
    const desc = decode(entry.match(/<media:description>([\s\S]*?)<\/media:description>/)?.[1] ?? "");
    const published = entry.match(/<published>([^<]+)<\/published>/)?.[1];
    const views = Number(entry.match(/<media:statistics views="(\d+)"/)?.[1] ?? 0);
    const likes = Number(entry.match(/<media:starRating count="(\d+)"/)?.[1] ?? 0);
    const link = entry.match(/<link rel="alternate" href="([^"]+)"/)?.[1] ?? `https://www.youtube.com/watch?v=${id}`;
    const tags = [...new Set([...(name + " " + desc).matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => m[1].toLowerCase()))].slice(0, 15);
    out.push({
      externalId: id,
      url: link,
      caption: name,
      hashtags: tags,
      durationS: null,
      postedAt: published ? Math.floor(new Date(published).getTime() / 1000) : null,
      coverUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      region: null,
      music: null,
      source: "account",
      platform: "youtube",
      category: /\/shorts\//.test(link) ? "Shorts" : null,
      account: { handle, nickname: title ?? null },
      stats: { views, likes, comments: 0, shares: 0 },
    });
  }
  return out;
}
