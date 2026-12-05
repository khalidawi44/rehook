// Version en ligne (GitHub Pages) : pas de serveur. Les données sont des fichiers publiés par GitHub
// toutes les demi-heures ; les filtres se font ici, les favoris et le « déjà vu » restent sur l'appareil.
import type { VideoCard } from "./api";

export const IS_STATIC = typeof window !== "undefined" && (window as unknown as { REHOOK_STATIC?: boolean }).REHOOK_STATIC === true;

const cache = new Map<string, Promise<unknown>>();
function raw<T>(rel: string): Promise<T> {
  if (!cache.has(rel)) {
    cache.set(
      rel,
      fetch(`static-api/${rel}.json`, { cache: "no-cache" }).then((r) => {
        if (!r.ok) throw new Error("Données pas encore publiées : réessaie dans quelques minutes.");
        return r.json();
      }),
    );
    // Les fichiers changent toutes les 30 min : on relit au bout de 2 min.
    setTimeout(() => cache.delete(rel), 120_000);
  }
  return cache.get(rel) as Promise<T>;
}
type ChannelList = { channels: { id: string; name: string }[]; active: string };
// La chaîne choisie est gardée sur l'appareil.
async function channelList(): Promise<ChannelList> {
  const l = await raw<ChannelList>("channels");
  const mine = localStorage.getItem("rehook.static.channel") ?? "";
  return { channels: l.channels, active: l.channels.some((c) => c.id === mine) ? mine : l.active };
}
async function file<T>(name: string): Promise<T> {
  return raw<T>(`${(await channelList()).active}/${name}`);
}

const lsSet = (key: string): Set<number> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(key) ?? "[]") as number[]);
  } catch {
    return new Set();
  }
};
const lsSave = (key: string, s: Set<number>) => localStorage.setItem(key, JSON.stringify([...s]));

async function allCards(): Promise<VideoCard[]> {
  const cards = await file<VideoCard[]>("videos");
  const favs = lsSet("rehook.static.favs");
  const seen = lsSet("rehook.static.seen");
  return cards.map((c) => ({ ...c, favorite: favs.has(c.id), seen: seen.has(c.id) }));
}

function filterCards(cards: VideoCard[], p: URLSearchParams): VideoCard[] {
  const now = Date.now() / 1000;
  const period = { "24h": 86400, "3d": 3 * 86400, "7d": 7 * 86400 }[p.get("period") ?? ""] ?? 0;
  const view = p.get("view") ?? "all";
  const q = (p.get("q") ?? "").toLowerCase();
  const dur = p.get("duration") ?? "all";
  const accountId = Number(p.get("accountId") ?? 0);
  let out = cards.filter((c) => {
    if (period && (c.postedAt ?? 0) < now - period) return false;
    if (view === "viral" && !c.metrics.viral) return false;
    if (view === "favorites" && !c.favorite) return false;
    if (p.get("followed") === "1" && !c.account.followed) return false;
    if (accountId && c.account.id !== accountId) return false;
    if (q && !`${c.caption} ${c.account.handle} ${c.hashtags.join(" ")}`.toLowerCase().includes(q)) return false;
    const d = c.durationS ?? 0;
    if (dur === "short" && !(d && d < 15)) return false;
    if (dur === "medium" && !(d >= 15 && d <= 60)) return false;
    if (dur === "long" && !(d > 60 && d <= 180)) return false;
    if (dur === "xlong" && !(d > 180)) return false;
    return true;
  });
  const key: Record<string, (c: VideoCard) => number> = {
    views: (c) => c.metrics.views,
    vph: (c) => c.metrics.viewsPerHour ?? 0,
    growth: (c) => c.metrics.growth ?? 0,
    engagement: (c) => c.metrics.engagement ?? 0,
    recent: (c) => c.postedAt ?? 0,
    score: (c) => (c.metrics.viewsPerHour ?? 0) * (c.metrics.viral ? 2 : 1),
  };
  const f = key[p.get("sort") ?? "views"] ?? key.views;
  out = out.sort((a, b) => f(b) - f(a));
  return out;
}

const EMPTY: Record<string, unknown> = {
  "/api/jobs": [],
  "/api/music": [],
  "/api/stickers": [],
  "/api/captures": [],
  "/api/projects": [],
  "/api/reminders": [],
  "/api/publish": [],
  "/api/montage": [],
  "/api/montage/sources": { videos: [], captures: [], renders: [] },
  "/api/publish/channels": { enabled: false, channels: [] },
  "/api/update": { available: false, phase: "idle", changes: [], error: null, log: [] },
  "/api/ideas": { running: false, result: null },
};

export async function staticReq<T>(url: string, init?: RequestInit): Promise<T> {
  const u = new URL(url, "http://x");
  const path = u.pathname;
  const method = (init?.method ?? "GET").toUpperCase();
  if (method !== "GET") {
    const fav = path.match(/^\/api\/videos\/(\d+)\/favorite$/);
    if (fav) {
      const s = lsSet("rehook.static.favs");
      const id = Number(fav[1]);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      lsSave("rehook.static.favs", s);
      return { favorite: s.has(id) } as T;
    }
    if (path === "/api/feed/seen") {
      const s = lsSet("rehook.static.seen");
      for (const id of (JSON.parse(String(init?.body ?? "{}")) as { ids?: number[] }).ids ?? []) s.add(id);
      lsSave("rehook.static.seen", s);
      return { ok: true } as T;
    }
    if (path === "/api/feed/reset") {
      localStorage.removeItem("rehook.static.seen");
      return { ok: true, n: 0 } as T;
    }
    const act = path.match(/^\/api\/channels\/([^/]+)\/activate$/);
    if (act) {
      localStorage.setItem("rehook.static.channel", decodeURIComponent(act[1]));
      return channelList() as Promise<T>;
    }
    if (path === "/api/alerts/seen") return { unseen: 0 } as T;
    if (path === "/api/refresh") throw new Error("Version en ligne : les vidéos se mettent à jour toutes seules toutes les 30 minutes.");
    throw new Error("Version en ligne, lecture seule : cette action se fait dans Rehook sur l'ordinateur.");
  }
  if (path === "/api/videos") return filterCards(await allCards(), u.searchParams) as T;
  const one = path.match(/^\/api\/videos\/(\d+)$/);
  if (one) {
    const c = (await allCards()).find((x) => x.id === Number(one[1]));
    if (!c) throw new Error("Vidéo introuvable");
    const snaps = await file<Record<string, unknown[]>>("snapshots").catch(() => ({}) as Record<string, unknown[]>);
    return { ...c, snapshots: snaps[String(c.id)] ?? [] } as T;
  }
  if (path === "/api/feed") {
    const all = await allCards();
    const cat = u.searchParams.get("category") ?? "";
    const pool = all.filter((c) => !cat || cat === "niche" || c.category === cat);
    const shuffled = pool.map((c) => [Math.random() + (c.seen ? 1 : 0), c] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    const counts = new Map<string, { n: number; unseen: number }>();
    for (const c of all) {
      if (!c.category) continue;
      const k = counts.get(c.category) ?? { n: 0, unseen: 0 };
      k.n++;
      if (!c.seen) k.unseen++;
      counts.set(c.category, k);
    }
    const categories = [{ key: "niche", n: all.length, unseen: all.filter((c) => !c.seen).length }, ...[...counts.entries()].map(([key, v]) => ({ key, ...v }))];
    return { cards: shuffled.slice(0, Number(u.searchParams.get("limit") ?? 24)), categories } as T;
  }
  if (path === "/api/channels") return channelList() as Promise<T>;
  if (path === "/api/trends") return file<T>(`trends-${u.searchParams.get("days") ?? 7}`);
  const direct: Record<string, string> = { "/api/stats": "stats", "/api/accounts": "accounts", "/api/settings": "settings", "/api/alerts": "alerts", "/api/packs": "packs" };
  if (direct[path]) return file<T>(direct[path]);
  if (path in EMPTY) return EMPTY[path] as T;
  throw new Error("Version en ligne : cette partie n'est disponible que dans Rehook sur l'ordinateur.");
}

// ---- Actions qui passent par GitHub (clé gardée sur l'appareil, jamais envoyée ailleurs qu'à GitHub) ----
const REPO = "khalidawi44/rehook";
const KEY = "rehook.static.github";
export const githubKey = () => localStorage.getItem(KEY) ?? "";
export const setGithubKey = (k: string) => (k.trim() ? localStorage.setItem(KEY, k.trim()) : localStorage.removeItem(KEY));

async function gh<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`https://api.github.com/repos/${REPO}/${path}`, {
    ...init,
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${githubKey()}`, "X-GitHub-Api-Version": "2022-11-28" },
  });
  if (r.status === 401) throw new Error("Clé GitHub refusée : elle est fausse ou expirée, refais-la.");
  if (r.status === 403 || r.status === 404) throw new Error("Clé GitHub sans les droits : il faut Actions et Contents en lecture et écriture sur le dépôt rehook.");
  if (!r.ok) throw new Error(`GitHub a répondu ${r.status}`);
  return (r.status === 204 ? {} : await r.json()) as T;
}

/** Demande à GitHub d'aller chercher la vidéo. Renvoie le nom sous lequel elle sera publiée. */
export async function requestImport(url: string): Promise<string> {
  const jeton = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 24);
  await gh("actions/workflows/pages.yml/dispatches", { method: "POST", body: JSON.stringify({ ref: "main", inputs: { url: url.trim(), jeton } }) });
  return jeton;
}

/** Où en est l'import : prêt (adresse du fichier), échec (raison) ou en cours. */
export async function importStatus(jeton: string): Promise<{ ready?: string; error?: string }> {
  const bust = `?t=${Date.now()}`;
  const v = await fetch(`t/${jeton}.mp4${bust}`, { method: "HEAD", cache: "no-store" }).catch(() => null);
  if (v?.ok) return { ready: `t/${jeton}.mp4` };
  const e = await fetch(`t/${jeton}.txt${bust}`, { cache: "no-store" }).catch(() => null);
  if (e?.ok) return { error: (await e.text()).slice(0, 300) };
  return {};
}

type OnlineChannel = { name: string; pack?: string; youtube?: string[] };
const b64 = (t: string) => btoa(String.fromCharCode(...new TextEncoder().encode(t)));
const unb64 = (t: string) => new TextDecoder().decode(Uint8Array.from(atob(t.replace(/\s/g, "")), (c) => c.charCodeAt(0)));

/** Crée une chaîne, ou ajoute des chaînes YouTube à une chaîne qui porte déjà ce nom. Visible après la publication suivante. */
export async function saveOnlineChannel(name: string, youtube: string[]): Promise<"created" | "updated"> {
  const links = youtube.map((l) => l.trim()).filter(Boolean);
  const bad = links.find((l) => !/^https:\/\/(www\.|m\.)?youtube\.com\//i.test(l));
  if (bad) throw new Error(`Ce lien n'est pas une chaîne YouTube : ${bad}`);
  const f = await gh<{ content: string; sha: string }>("contents/online/chaines.json");
  const list = JSON.parse(unb64(f.content)) as OnlineChannel[];
  const existing = list.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
  if (existing) existing.youtube = [...new Set([...(existing.youtube ?? []), ...links])];
  else list.push({ name: name.trim(), youtube: links });
  await gh("contents/online/chaines.json", {
    method: "PUT",
    body: JSON.stringify({ message: `Version en ligne : chaîne « ${name.trim()} »`, content: b64(JSON.stringify(list, null, 2) + "\n"), sha: f.sha }),
  });
  return existing ? "updated" : "created";
}
