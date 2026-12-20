// Republication des reels Instagram sur la Page Facebook (Fabrice, 20/12/2026).
// La Page vient d'être créée et reste vide : Rehook reprend les reels du compte Instagram relié à la Page,
// du plus ancien au plus récent, et les republie sur la Page, un par jour à l'heure choisie (avec leur texte).
// API officielle de Meta : liste des médias Instagram (droit instagram_basic), puis publication de reel sur la Page
// (droits pages_manage_posts et publish_video), en trois temps : start, envoi du fichier par son adresse, finish.
import fs from "node:fs";
import path from "node:path";
import type { Express } from "express";
import { DATA_DIR } from "./paths.js";
import { getSettings } from "./db.js";
import { fbCreds, graph, graphPost, GRAPH_VERSION } from "./facebook.js";

const DIR = path.join(DATA_DIR, "facebook");
type ItemState = { status: "à publier" | "en cours" | "publié" | "erreur" | "ignoré" | "déjà sur Facebook"; fbId?: string; url?: string; at?: number; error?: string };
type Etat = { enabled: boolean; heure: string; parJour: number; items: Record<string, ItemState>; dernierJour?: string; publiesCeJour?: number };
type IgMedia = { id: string; caption?: string; media_type: string; media_product_type?: string; media_url?: string; thumbnail_url?: string; permalink?: string; timestamp: string };

const file = (c: string) => path.join(DIR, `${c}-republication.json`);
function lire(c: string): Etat {
  try {
    return { enabled: false, heure: "18:30", parJour: 1, items: {}, ...(JSON.parse(fs.readFileSync(file(c), "utf8")) as Partial<Etat>) };
  } catch {
    return { enabled: false, heure: "18:30", parJour: 1, items: {} };
  }
}
function ecrire(c: string, e: Etat) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(file(c), JSON.stringify(e, null, 1));
}
const debut = (t: string) => t.replace(/\s+/g, " ").trim().slice(0, 80).toLowerCase();
const jour = (d = new Date()) => d.toLocaleDateString("fr-CA");

/** Reels du compte Instagram relié à la Page, du plus ancien au plus récent. */
async function reelsInstagram(c: string): Promise<{ igUser: string; medias: IgMedia[] }> {
  const { token, page } = fbCreds(c);
  const p = await graph<{ instagram_business_account?: { id: string; username?: string } }>(`${page || "me"}?fields=instagram_business_account{id,username}`, token);
  const ig = p.instagram_business_account;
  if (!ig) throw new Error("Aucun compte Instagram professionnel n'est relié à cette Page.");
  const medias: IgMedia[] = [];
  let next: string | null = `${ig.id}/media?fields=id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp&limit=50`;
  for (let i = 0; next && i < 10; i++) {
    const r: { data: IgMedia[]; paging?: { cursors?: { after?: string }; next?: string } } = await graph(next, token);
    medias.push(...r.data);
    next = r.paging?.next && r.paging.cursors?.after ? `${ig.id}/media?fields=id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp&limit=50&after=${r.paging.cursors.after}` : null;
  }
  const reels = medias.filter((m) => m.media_type === "VIDEO" || m.media_product_type === "REELS");
  reels.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  return { igUser: ig.username ?? "", medias: reels };
}

/** Débuts de textes des reels et publications déjà sur la Page : pour ne pas republier deux fois. */
async function dejaSurFacebook(c: string): Promise<Set<string>> {
  const { token, page } = fbCreds(c);
  const s = new Set<string>();
  for (const q of [`${page}/video_reels?fields=description&limit=100`, `${page}/posts?fields=message&limit=100`]) {
    try {
      const r = await graph<{ data: { description?: string; message?: string }[] }>(q, token);
      for (const x of r.data) {
        const t = x.description ?? x.message ?? "";
        if (t.trim()) s.add(debut(t));
      }
    } catch {
      // liste indisponible : on se fie à l'état gardé par Rehook
    }
  }
  return s;
}

async function publier(c: string, m: IgMedia, log: (l: string) => void): Promise<ItemState> {
  const { token, page } = fbCreds(c);
  if (!m.media_url) throw new Error("Instagram ne donne pas l'adresse de la vidéo (droit instagram_basic manquant ?)");
  const start = await graphPost<{ video_id: string; upload_url?: string }>(`${page}/video_reels`, { upload_phase: "start" }, token);
  const up = await fetch(start.upload_url || `https://rupload.facebook.com/video-upload/${GRAPH_VERSION()}/${start.video_id}`, {
    method: "POST",
    headers: { Authorization: `OAuth ${token}`, file_url: m.media_url },
  });
  const upb = (await up.json().catch(() => ({}))) as { success?: boolean; error?: { message?: string } };
  if (!up.ok || upb.error) throw new Error("envoi de la vidéo refusé : " + (upb.error?.message ?? up.status));
  await graphPost(`${page}/video_reels`, { upload_phase: "finish", video_id: start.video_id, video_state: "PUBLISHED", description: m.caption ?? "" }, token);
  // Facebook traite la vidéo : on attend qu'elle soit en ligne (5 minutes au plus)
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 10_000));
    let st: { status?: { video_status?: string; processing_phase?: { status?: string; error?: { message?: string } }; publishing_phase?: { status?: string; error?: { message?: string } } }; permalink_url?: string };
    try {
      st = await graph(`${start.video_id}?fields=status,permalink_url`, token);
    } catch {
      continue; // réponse passagère : on réessaie
    }
    const err = st.status?.processing_phase?.error?.message || st.status?.publishing_phase?.error?.message;
    if (err) throw new Error(err);
    if (st.status?.publishing_phase?.status === "complete" || st.status?.video_status === "ready" || st.status?.video_status === "published") {
      const url = st.permalink_url ? (st.permalink_url.startsWith("http") ? st.permalink_url : "https://www.facebook.com" + st.permalink_url) : `https://www.facebook.com/reel/${start.video_id}`;
      log(`Facebook : reel republié (${(m.caption ?? "").slice(0, 50)}) ${url}`);
      return { status: "publié", fbId: start.video_id, url, at: Date.now() };
    }
  }
  // Toujours en traitement : Facebook le mettra en ligne seul, on le compte comme publié
  return { status: "publié", fbId: start.video_id, url: `https://www.facebook.com/reel/${start.video_id}`, at: Date.now(), error: "encore en traitement chez Facebook au moment du relevé" };
}

const enCours = new Set<string>();
async function publierUn(c: string, igId: string | null, log: (l: string) => void): Promise<ItemState | null> {
  if (enCours.has(c)) throw new Error("Une publication est déjà en cours pour cette chaîne.");
  enCours.add(c);
  try {
    const e = lire(c);
    const { medias } = await reelsInstagram(c);
    const deja = await dejaSurFacebook(c);
    let m: IgMedia | undefined;
    if (igId) m = medias.find((x) => x.id === igId);
    else
      m = medias.find((x) => {
        const s = e.items[x.id]?.status;
        if (s && s !== "à publier" && s !== "erreur") return false;
        if (x.caption && deja.has(debut(x.caption))) {
          e.items[x.id] = { status: "déjà sur Facebook" };
          return false;
        }
        return true;
      });
    if (!m) {
      ecrire(c, e);
      return null;
    }
    e.items[m.id] = { status: "en cours" };
    ecrire(c, e);
    let r: ItemState;
    try {
      r = await publier(c, m, log);
    } catch (err) {
      r = { status: "erreur", error: (err as Error).message, at: Date.now() };
      log(`Facebook : republication refusée : ${(err as Error).message}`);
    }
    const e2 = lire(c);
    e2.items[m.id] = r;
    if (r.status === "publié") {
      const d = jour();
      e2.publiesCeJour = e2.dernierJour === d ? (e2.publiesCeJour ?? 0) + 1 : 1;
      e2.dernierJour = d;
    }
    ecrire(c, e2);
    return r;
  } finally {
    enCours.delete(c);
  }
}

/** Toutes les 5 minutes : pour chaque chaîne en marche, publie le suivant si l'heure est passée et le quota du jour pas atteint. */
function planificateur(log: (l: string) => void) {
  const tick = async () => {
    for (const ch of getSettings().channels) {
      const e = lire(ch.id);
      if (!e.enabled || !fbCreds(ch.id).token) continue;
      const now = new Date();
      const [h, mi] = e.heure.split(":").map(Number);
      if (now.getHours() * 60 + now.getMinutes() < h * 60 + mi) continue;
      const faits = e.dernierJour === jour(now) ? (e.publiesCeJour ?? 0) : 0;
      if (faits >= Math.max(1, e.parJour)) continue;
      try {
        const r = await publierUn(ch.id, null, log);
        if (!r) {
          const e2 = lire(ch.id);
          e2.enabled = false;
          ecrire(ch.id, e2);
          log(`Facebook (${ch.name}) : tous les reels Instagram sont sur la Page, republication arrêtée.`);
        }
      } catch (err) {
        log(`Facebook (${ch.name}) : ${(err as Error).message}`);
      }
    }
  };
  setInterval(() => void tick(), 5 * 60_000);
  setTimeout(() => void tick(), 60_000);
}

export function registerFacebookRepub(app: Express, log: (l: string) => void) {
  planificateur(log);
  app.get("/api/facebook/republication", async (_req, res) => {
    const c = getSettings().activeChannel;
    const e = lire(c);
    if (!fbCreds(c).token) return void res.json({ ...e, connected: false, items: [] });
    try {
      const { igUser, medias } = await reelsInstagram(c);
      const deja = await dejaSurFacebook(c);
      const items = medias.map((m) => {
        let st = e.items[m.id] ?? { status: "à publier" as const };
        if (st.status === "à publier" && m.caption && deja.has(debut(m.caption))) st = { status: "déjà sur Facebook" };
        return { id: m.id, caption: m.caption ?? "", date: Date.parse(m.timestamp), permalink: m.permalink ?? "", thumb: m.thumbnail_url ?? null, ...st };
      });
      const reste = items.filter((i) => i.status === "à publier" || i.status === "erreur").length;
      res.json({ connected: true, enabled: e.enabled, heure: e.heure, parJour: e.parJour, igUser, items, reste, faitsAujourdhui: e.dernierJour === jour() ? (e.publiesCeJour ?? 0) : 0 });
    } catch (err) {
      res.json({ connected: true, enabled: e.enabled, heure: e.heure, parJour: e.parJour, items: [], error: (err as Error).message });
    }
  });
  app.post("/api/facebook/republication/reglages", (req, res) => {
    const c = getSettings().activeChannel;
    const e = lire(c);
    if (typeof req.body?.enabled === "boolean") e.enabled = req.body.enabled;
    if (typeof req.body?.heure === "string" && /^\d{1,2}:\d{2}$/.test(req.body.heure)) e.heure = req.body.heure;
    if (req.body?.parJour != null) e.parJour = Math.min(5, Math.max(1, Math.round(Number(req.body.parJour)) || 1));
    ecrire(c, e);
    res.json({ ok: true });
  });
  app.post("/api/facebook/republication/:id/:action", async (req, res) => {
    const c = getSettings().activeChannel;
    const id = String(req.params.id);
    const action = String(req.params.action);
    const e = lire(c);
    if (action === "ignorer") e.items[id] = { status: "ignoré" };
    else if (action === "remettre") delete e.items[id];
    else if (action === "publier") {
      try {
        const r = await publierUn(c, id === "suivant" ? null : id, log);
        return void res.json({ ok: !!r && r.status === "publié", result: r, rien: !r });
      } catch (err) {
        return void res.status(400).json({ error: (err as Error).message });
      }
    } else return void res.status(400).json({ error: "Action inconnue" });
    ecrire(c, e);
    res.json({ ok: true });
  });
}
