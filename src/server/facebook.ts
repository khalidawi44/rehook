// Onglet Facebook (Fabrice, 20/12/2026) : statistiques de la Page Facebook de chaque chaîne Rehook,
// lues avec l'API officielle de Meta (Graph API) et une clé de Page.
// La clé reste dans E:\REHOOK\.env (FB_TOKEN_<CHAÎNE>, FB_PAGE_<CHAÎNE>), jamais dans le dépôt ni renvoyée à l'écran.
import fs from "node:fs";
import path from "node:path";
import type { Express } from "express";
import { DATA_DIR, ROOT } from "./paths.js";
import { getSettings } from "./db.js";

export const GRAPH_VERSION = () => process.env.FB_GRAPH_VERSION || "v23.0";
const GRAPH = () => `${process.env.FB_GRAPH_BASE || "https://graph.facebook.com"}/${GRAPH_VERSION()}`;
const HIST_DIR = path.join(DATA_DIR, "facebook");
const key = (chaine: string) => chaine.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
const tokenOf = (chaine: string) => process.env[`FB_TOKEN_${key(chaine)}`] || "";
const pageOf = (chaine: string) => process.env[`FB_PAGE_${key(chaine)}`] || "";

export function fbCreds(chaine: string) {
  return { token: tokenOf(chaine), page: pageOf(chaine) };
}
type GraphErr = { error?: { message?: string; code?: number; type?: string } };
export async function graph<T>(pathQs: string, token: string): Promise<T> {
  const url = `${GRAPH()}/${pathQs}${pathQs.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(token)}`;
  const r = await fetch(url);
  const b = (await r.json().catch(() => ({}))) as T & GraphErr;
  if (!r.ok || (b as GraphErr).error) {
    const e = (b as GraphErr).error;
    throw new Error(e?.message ? `Facebook : ${e.message}` : `Facebook : réponse ${r.status}`);
  }
  return b;
}

/** Appel en écriture (POST, paramètres en formulaire). */
export async function graphPost<T>(p: string, params: Record<string, string>, token: string): Promise<T> {
  const r = await fetch(`${GRAPH()}/${p}`, { method: "POST", body: new URLSearchParams({ ...params, access_token: token }) });
  const b = (await r.json().catch(() => ({}))) as T & GraphErr;
  if (!r.ok || (b as GraphErr).error) {
    const e = (b as GraphErr).error;
    throw new Error(e?.message ? `Facebook : ${e.message}` : `Facebook : réponse ${r.status}`);
  }
  return b;
}

/** Écrit ou remplace des lignes CLE=valeur dans .env (garde le reste du fichier tel quel). */
function setEnv(vals: Record<string, string>) {
  const f = path.join(ROOT, ".env");
  let txt = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "";
  const eol = txt.includes("\r\n") ? "\r\n" : "\n";
  for (const [k, v] of Object.entries(vals)) {
    const line = `${k}=${v}`;
    const re = new RegExp(`^${k}=.*$`, "m");
    if (re.test(txt)) txt = txt.replace(re, line);
    else txt = txt.replace(/\s*$/, "") + (txt ? eol : "") + line + eol;
    process.env[k] = v;
  }
  fs.writeFileSync(f, txt);
}

export type FbPost = {
  id: string;
  kind: "publication" | "reel";
  text: string;
  createdAt: number;
  url: string;
  picture: string | null;
  reactions: number | null;
  comments: number | null;
  shares: number | null;
  plays: number | null;
  reach: number | null;
};
type Hist = { at: number; followers: number | null; fans: number | null }[];

function histFile(chaine: string) {
  return path.join(HIST_DIR, `${chaine}.json`);
}
function readHist(chaine: string): Hist {
  try {
    return JSON.parse(fs.readFileSync(histFile(chaine), "utf8")) as Hist;
  } catch {
    return [];
  }
}
function addHist(chaine: string, followers: number | null, fans: number | null) {
  const h = readHist(chaine);
  const last = h[h.length - 1];
  // Un relevé par heure au plus
  if (last && Date.now() - last.at < 3600_000) {
    last.followers = followers;
    last.fans = fans;
  } else h.push({ at: Date.now(), followers, fans });
  fs.mkdirSync(HIST_DIR, { recursive: true });
  fs.writeFileSync(histFile(chaine), JSON.stringify(h.slice(-2000)));
}

const INSIGHTS = [
  ["page_impressions_unique", "Personnes touchées"],
  ["page_post_engagements", "Interactions avec les publications"],
  ["page_video_views", "Vues de vidéos"],
  ["page_views_total", "Visites de la Page"],
  ["page_follows", "Abonnés (Meta)"],
] as const;

async function stats(chaine: string) {
  const token = tokenOf(chaine);
  if (!token) return { connected: false as const };
  const pageId = pageOf(chaine) || "me";
  const warnings: string[] = [];
  const page = await graph<{
    id: string;
    name: string;
    link?: string;
    fan_count?: number;
    followers_count?: number;
    picture?: { data?: { url?: string } };
    instagram_business_account?: { username?: string; followers_count?: number; media_count?: number };
  }>(`${pageId}?fields=id,name,link,fan_count,followers_count,picture{url},instagram_business_account{username,followers_count,media_count}`, token);
  addHist(chaine, page.followers_count ?? null, page.fan_count ?? null);

  const posts: FbPost[] = [];
  try {
    const r = await graph<{ data: { id: string; message?: string; created_time: string; permalink_url?: string; full_picture?: string; shares?: { count: number }; reactions?: { summary?: { total_count: number } }; comments?: { summary?: { total_count: number } } }[] }>(
      `${page.id}/posts?fields=id,message,created_time,permalink_url,full_picture,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)&limit=50`,
      token,
    );
    for (const p of r.data)
      posts.push({
        id: p.id,
        kind: "publication",
        text: p.message ?? "",
        createdAt: Date.parse(p.created_time),
        url: p.permalink_url ?? `https://www.facebook.com/${p.id}`,
        picture: p.full_picture ?? null,
        reactions: p.reactions?.summary?.total_count ?? null,
        comments: p.comments?.summary?.total_count ?? null,
        shares: p.shares?.count ?? 0,
        plays: null,
        reach: null,
      });
  } catch (e) {
    warnings.push("Publications non lues : " + (e as Error).message);
  }
  try {
    const r = await graph<{ data: { id: string; description?: string; created_time?: string; updated_time?: string; permalink_url?: string; picture?: string }[] }>(
      `${page.id}/video_reels?fields=id,description,created_time,updated_time,permalink_url,picture&limit=50`,
      token,
    );
    for (const v of r.data) {
      const reel: FbPost = {
        id: v.id,
        kind: "reel",
        text: v.description ?? "",
        createdAt: Date.parse(v.created_time ?? v.updated_time ?? "") || 0,
        url: v.permalink_url ? (v.permalink_url.startsWith("http") ? v.permalink_url : "https://www.facebook.com" + v.permalink_url) : `https://www.facebook.com/reel/${v.id}`,
        picture: v.picture ?? null,
        reactions: null,
        comments: null,
        shares: null,
        plays: null,
        reach: null,
      };
      try {
        const ins = await graph<{ data: { name: string; values: { value: number | Record<string, number> }[] }[] }>(`${v.id}/video_insights`, token);
        const val = (n: string) => {
          const m = ins.data.find((x) => x.name === n);
          const x = m?.values?.[0]?.value;
          return typeof x === "number" ? x : x && typeof x === "object" ? Object.values(x).reduce((a, b) => a + b, 0) : null;
        };
        reel.plays = val("blue_reels_play_count") ?? val("fb_reels_total_plays");
        reel.reach = val("post_impressions_unique");
        reel.reactions = val("post_video_likes_by_reaction_type");
        const soc = ins.data.find((x) => x.name === "post_video_social_actions")?.values?.[0]?.value;
        if (soc && typeof soc === "object") {
          reel.comments = (soc as Record<string, number>).COMMENT ?? null;
          reel.shares = (soc as Record<string, number>).SHARE ?? null;
        }
      } catch {
        // chiffres du reel indisponibles (droit read_insights manquant ou reel trop récent)
      }
      // Un reel apparaît aussi parmi les publications : on garde la fiche du reel, plus complète
      const dup = posts.findIndex((p) => p.id.endsWith("_" + v.id));
      if (dup >= 0) {
        reel.reactions ??= posts[dup].reactions;
        reel.comments ??= posts[dup].comments;
        reel.shares ??= posts[dup].shares;
        posts.splice(dup, 1);
      }
      posts.push(reel);
    }
  } catch (e) {
    warnings.push("Reels non lus : " + (e as Error).message);
  }
  posts.sort((a, b) => b.createdAt - a.createdAt);

  const insights: { name: string; label: string; total: number; days: { day: string; value: number }[] }[] = [];
  for (const [name, label] of INSIGHTS) {
    try {
      const r = await graph<{ data: { values: { value: number; end_time: string }[] }[] }>(`${page.id}/insights?metric=${name}&period=day&date_preset=last_28d`, token);
      const vals = r.data[0]?.values ?? [];
      insights.push({ name, label, total: vals.reduce((a, v) => a + (Number(v.value) || 0), 0), days: vals.map((v) => ({ day: v.end_time.slice(0, 10), value: Number(v.value) || 0 })) });
    } catch {
      // mesure retirée par Meta ou droit manquant : on n'affiche pas
    }
  }
  if (!insights.length) warnings.push("Statistiques de la Page (28 jours) indisponibles : la clé n'a peut-être pas le droit read_insights, ou la Page n'a pas encore assez d'activité.");

  return {
    connected: true as const,
    page: {
      id: page.id,
      name: page.name,
      link: page.link ?? `https://www.facebook.com/${page.id}`,
      picture: page.picture?.data?.url ?? null,
      followers: page.followers_count ?? null,
      fans: page.fan_count ?? null,
      instagram: page.instagram_business_account ? { username: page.instagram_business_account.username ?? "", followers: page.instagram_business_account.followers_count ?? null, posts: page.instagram_business_account.media_count ?? null } : null,
    },
    posts,
    insights,
    history: readHist(chaine),
    warnings,
    at: Date.now(),
  };
}

/** Clé collée par Fabrice : clé de Page, ou clé d'utilisateur (on en tire la clé de la Page choisie). */
async function saveToken(chaine: string, raw: string, pageWanted?: string) {
  let token = raw.trim();
  if (!/^[A-Za-z0-9._-]{30,}$/.test(token)) throw new Error("Ce n'est pas une clé Facebook (une longue suite de lettres et de chiffres).");
  // Clé longue durée si l'appli est renseignée dans .env (sinon la clé collée expire au bout de quelques heures)
  const appId = process.env.FB_APP_ID, secret = process.env.FB_APP_SECRET;
  let longue = false;
  if (appId && secret) {
    try {
      const r = await graph<{ access_token: string }>(`oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(appId)}&client_secret=${encodeURIComponent(secret)}&fb_exchange_token=${encodeURIComponent(token)}`, token);
      token = r.access_token;
      longue = true;
    } catch {
      // déjà une clé de Page, ou appli mal renseignée : on garde la clé telle quelle
    }
  }
  // Clé d'utilisateur ? On liste ses Pages.
  let pages: { id: string; name: string; access_token: string }[] = [];
  try {
    pages = (await graph<{ data: { id: string; name: string; access_token: string }[] }>("me/accounts?fields=id,name,access_token&limit=100", token)).data;
  } catch {
    // clé de Page : pas de liste
  }
  if (pages.length) {
    const p = pages.find((x) => x.id === pageWanted) ?? (pages.length === 1 ? pages[0] : null);
    if (!p) return { choose: pages.map(({ id, name }) => ({ id, name })) };
    setEnv({ [`FB_TOKEN_${key(chaine)}`]: p.access_token, [`FB_PAGE_${key(chaine)}`]: p.id });
    return { ok: true, page: p.name, longue };
  }
  const me = await graph<{ id: string; name: string }>("me?fields=id,name", token);
  setEnv({ [`FB_TOKEN_${key(chaine)}`]: token, [`FB_PAGE_${key(chaine)}`]: me.id });
  return { ok: true, page: me.name, longue };
}

export function registerFacebook(app: Express) {
  app.get("/api/facebook", async (_req, res) => {
    const s = getSettings();
    const ch = s.channels.find((c) => c.id === s.activeChannel);
    try {
      res.json({ chaine: { id: s.activeChannel, name: ch?.name ?? s.activeChannel }, appli: !!(process.env.FB_APP_ID && process.env.FB_APP_SECRET), ...(await stats(s.activeChannel)) });
    } catch (e) {
      res.json({ chaine: { id: s.activeChannel, name: ch?.name ?? s.activeChannel }, connected: true, error: (e as Error).message, history: readHist(s.activeChannel) });
    }
  });
  app.post("/api/facebook/token", async (req, res) => {
    try {
      res.json(await saveToken(getSettings().activeChannel, String(req.body?.token ?? ""), req.body?.page ? String(req.body.page) : undefined));
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });
  app.delete("/api/facebook/token", (_req, res) => {
    const c = getSettings().activeChannel;
    setEnv({ [`FB_TOKEN_${key(c)}`]: "", [`FB_PAGE_${key(c)}`]: "" });
    res.json({ ok: true });
  });
}
