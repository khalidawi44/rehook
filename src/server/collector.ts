// Orchestration des relevés.
import { suivreChaine } from "./recreate/analyze.js";
// - Découverte (toutes les N minutes) : comptes suivis, hashtags, mots-clés.
// - Veille (toutes les 2 minutes par défaut) : relecture des compteurs des
//   vidéos récentes, détection « ça explose », alertes.
import { fetchGenericVideo } from "./providers/ytdlp.js";
import { db, followedHandles, followedYouTube, getSettings, now, upsertVideo, type CollectedVideo, type VideoRow } from "./db.js";
import { fetchYouTubeFeed, resolveYouTubeChannel } from "./providers/youtube.js";
import { cacheCover } from "./covers.js";
import { detectAlert } from "./alerts.js";
import { fetchTikTokVideo } from "./providers/tiktok-page.js";
import { apifyCollect } from "./providers/apify.js";
import {
  browserCollectAccount,
  browserCollectExplore,
  browserCollectExploreCategories,
  browserCollectHashtag,
  browserCollectKeyword,
} from "./providers/tiktok-browser.js";

export type RunState = {
  running: boolean;
  startedAt: number | null;
  step: string;
  log: string[];
  watch: { running: boolean; lastAt: number | null; nextAt: number | null; lastCount: number; lastAlerts: number };
};

export const runState: RunState = {
  running: false,
  startedAt: null,
  step: "",
  log: [],
  watch: { running: false, lastAt: null, nextAt: null, lastCount: 0, lastAlerts: 0 },
};

export const log = (line: string) => {
  const stamp = new Date().toISOString().slice(11, 19);
  runState.log.push(`${stamp} ${line}`);
  if (runState.log.length > 300) runState.log.shift();
  console.log("[rehook]", line);
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function discoveryMode(): "browser" | "apify" | "none" {
  const m = (process.env.NICHE_DISCOVERY ?? "browser").toLowerCase();
  return m === "apify" || m === "none" ? m : "browser";
}

async function discover(): Promise<CollectedVideo[]> {
  const settings = getSettings();
  const followed = followedHandles(settings.activeChannel);
  const mode = discoveryMode();
  const per = settings.videosPerSource;
  const out: CollectedVideo[] = [];
  // YouTube d'abord : flux officiel de chaque chaîne suivie, sans navigateur, donc fiable partout.
  for (const yt of followedYouTube(settings.activeChannel)) {
    runState.step = `YouTube ${yt.nickname ?? yt.handle}`;
    try {
      let channelId = yt.external_id;
      if (!channelId) {
        channelId = (await resolveYouTubeChannel(yt.handle)).channelId;
        db.prepare("UPDATE accounts SET external_id = ? WHERE id = ?").run(channelId, yt.id);
      }
      const all = await fetchYouTubeFeed(channelId, yt.handle, yt.nickname);
      // Chaîne à sujet (ex. GTA 6) : une chaîne YouTube généraliste ne donne que ses vidéos sur le sujet.
      // Une chaîne dont le nom porte déjà le sujet (Rockstar Games, GTA Series Videos) est gardée en entier.
      const topic = (settings.topic ?? []).map((t) => t.toLowerCase());
      const dedicated = topic.some((t) => `${yt.handle} ${yt.nickname ?? ""}`.toLowerCase().includes(t));
      const vids = !topic.length || dedicated ? all : all.filter((v) => topic.some((t) => `${v.caption} ${v.hashtags.join(" ")}`.toLowerCase().includes(t)));
      log(`YouTube ${yt.nickname ?? yt.handle} : ${vids.length} vidéo(s)${vids.length < all.length ? ` sur le sujet (${all.length} dans le flux)` : ""}`);
      out.push(...vids);
    } catch (e) {
      log(`YouTube ${yt.handle} : ${(e as Error).message}`);
    }
    await sleep(400);
  }
  if (mode === "none") {
    log("découverte désactivée (NICHE_DISCOVERY=none)");
    return out;
  }
  if (mode === "apify") {
    if (settings.hashtags.length) out.push(...(await apifyCollect({ hashtags: settings.hashtags }, per, log)));
    if (settings.keywords.length) out.push(...(await apifyCollect({ searchQueries: settings.keywords }, per, log)));
    if (followed.length) out.push(...(await apifyCollect({ profiles: followed }, per, log)));
    return out;
  }
  // TikTok sert des listes vides au navigateur anonyme : la découverte passe par le navigateur connecté
  // (« Connecter mes comptes »), en arrière-plan. Pour ne pas faire repérer le compte comme un robot,
  // au plus une lecture connectée toutes les 20 minutes ; entre deux, le navigateur anonyme (Fabrice, 20/12/2026).
  const useLogged = Date.now() - lastLoggedRun >= LOGGED_GAP_MS;
  if (useLogged) lastLoggedRun = Date.now();
  for (const h of followed) {
    runState.step = `compte @${h}`;
    try {
      // Comptes suivis : on lit toutes leurs vidéos récentes (réglage « Vidéos par compte suivi »), sans tri de viralité.
      out.push(...(await browserCollectAccount(h, Math.max(per, settings.videosPerAccount), log, useLogged)));
    } catch (e) {
      log(`compte @${h} : ${(e as Error).message}`);
      if (/Playwright n'est pas installé|Executable doesn't exist/.test((e as Error).message)) break;
    }
  }
  for (const tag of settings.hashtags) {
    runState.step = `hashtag #${tag}`;
    try {
      out.push(...(await browserCollectHashtag(tag, per, log, useLogged)));
    } catch (e) {
      log(`hashtag #${tag} : ${(e as Error).message}`);
      break;
    }
  }
  for (const kw of settings.keywords) {
    runState.step = `recherche « ${kw} »`;
    try {
      out.push(...(await browserCollectKeyword(kw, per, log, useLogged)));
    } catch (e) {
      log(`recherche « ${kw} » : ${(e as Error).message}`);
      break;
    }
  }
  // Le fil varié (page Explorer) n'a de sens que pour une chaîne généraliste : pas pour une chaîne à sujet précis comme GTA 6.
  const channelPack = settings.packLoaded.split(",")[0];
  if (settings.feedEnabled && channelPack !== "gta6") {
    // Fil varié : toutes les catégories de la page Explorer, pour avoir de tout comme sur TikTok.
    runState.step = "fil varié (Explorer)";
    try {
      out.push(...(await browserCollectExploreCategories(Math.min(per, 24), log)));
    } catch (e) {
      log(`explorer : ${(e as Error).message}`);
    }
  } else if (!followed.length && !settings.hashtags.length && !settings.keywords.length) {
    runState.step = "page Explorer";
    try {
      out.push(...(await browserCollectExplore(per, log)));
    } catch (e) {
      log(`explorer : ${(e as Error).message}`);
    }
  }
  return out;
}

let lastLoggedRun = 0;
const LOGGED_GAP_MS = 20 * 60_000;

/** Relit les pages des vidéos récentes : un relevé de plus, et détection d'alerte. */
async function refreshStats(maxVideos: number, delayMs: number): Promise<{ ok: number; total: number; alerts: number }> {
  const s = getSettings();
  const since = now() - s.watchHours * 3600;
  const rows = db
    .prepare(
      `SELECT v.* FROM videos v
       WHERE v.source <> 'demo' AND v.platform = 'tiktok' AND (v.posted_at IS NULL OR v.posted_at >= ?)
       ORDER BY v.last_seen_at ASC LIMIT ?`,
    )
    .all(since, maxVideos) as VideoRow[];
  let ok = 0;
  let alerts = 0;
  for (const v of rows) {
    try {
      const fresh = await fetchTikTokVideo(v.url, v.source);
      const { video } = upsertVideo(fresh);
      if (detectAlert(video, false)) alerts++;
      ok++;
    } catch (e) {
      log(`stats ${v.url} : ${(e as Error).message}`);
      db.prepare("UPDATE videos SET last_seen_at = ? WHERE id = ?").run(now(), v.id);
    }
    await sleep(delayMs + Math.random() * 300);
  }
  return { ok, total: rows.length, alerts };
}

export async function runCollection(opts: { discover?: boolean; refresh?: boolean } = {}): Promise<string> {
  if (runState.running) return "Un relevé est déjà en cours";
  runState.running = true;
  runState.startedAt = now();
  runState.step = "démarrage";
  runState.log = [];
  const runId = Number(db.prepare("INSERT INTO runs(started_at) VALUES(?)").run(runState.startedAt).lastInsertRowid);
  let summary = "";
  try {
    let added = 0;
    let seen = 0;
    let alerts = 0;
    if (opts.discover ?? true) {
      runState.step = "découverte";
      const channel = getSettings().activeChannel;
      const found = await discover();
      for (const cv of found) {
        const { video, isNew } = upsertVideo(cv);
        // Chaque chaîne est étanche : tout ce qu'elle relève (comptes, hashtags, recherches, fil Explorer) porte son identifiant.
        if (!video.channel_id) db.prepare("UPDATE videos SET channel_id = ? WHERE id = ?").run(channel, video.id);
        seen++;
        if (isNew) added++;
        if (detectAlert(video, isNew)) alerts++;
        await cacheCover(video);
      }
    }
    if (opts.refresh ?? true) {
      runState.step = "compteurs";
      const r = await refreshStats(120, 900);
      alerts += r.alerts;
      if (r.total) log(`compteurs rafraîchis : ${r.ok}/${r.total}`);
    }
    summary = `${seen} vidéo(s) vue(s), ${added} nouvelle(s), ${alerts} alerte(s)`;
    log("terminé : " + summary);
    db.prepare("UPDATE runs SET finished_at = ?, ok = 1, summary = ? WHERE id = ?").run(now(), summary, runId);
  } catch (e) {
    summary = "erreur : " + (e as Error).message;
    log(summary);
    db.prepare("UPDATE runs SET finished_at = ?, ok = 0, summary = ? WHERE id = ?").run(now(), summary, runId);
  } finally {
    runState.running = false;
    runState.step = "";
  }
  return summary;
}

/** Boucle de veille : rapide, silencieuse, une alerte dès qu'une vidéo décolle. */
export async function runWatch(): Promise<void> {
  if (runState.watch.running || runState.running) return;
  runState.watch.running = true;
  try {
    const r = await refreshStats(80, 450);
    runState.watch.lastAt = now();
    runState.watch.lastCount = r.ok;
    runState.watch.lastAlerts = r.alerts;
    if (r.alerts) log(`veille : ${r.alerts} alerte(s) sur ${r.ok} vidéo(s)`);
  } catch (e) {
    log("veille : " + (e as Error).message);
  } finally {
    runState.watch.running = false;
    const m = getSettings().watchMinutes;
    runState.watch.nextAt = m > 0 ? now() + m * 60 : null;
  }
}

/** Import manuel d'une ou plusieurs URL TikTok. */
export async function importUrls(urls: string[], channelId?: string): Promise<{ ok: number; errors: string[]; ids: number[] }> {
  const target = channelId || getSettings().activeChannel;
  let ok = 0;
  const errors: string[] = [];
  const ids: number[] = [];
  for (const u of urls) {
    try {
      const cv = /tiktok\.com/.test(u) ? await fetchTikTokVideo(u, "import") : await fetchGenericVideo(u, "import");
      const { video, isNew } = upsertVideo(cv);
      // Import manuel : la vidéo va dans la chaîne active, même si elle était déjà dans une autre (Fabrice, 20/12/2026 :
      // une vidéo importée par erreur dans Miftah, réimportée depuis « Galerie des conneries », doit y passer).
      db.prepare("UPDATE videos SET channel_id = ? WHERE id = ?").run(target, video.id);
      suivreChaine(video.id);
      // Marquée « importée » même si elle était déjà connue par un relevé : elle apparaît dans « Mes imports ».
      db.prepare("UPDATE videos SET imported_at = ? WHERE id = ?").run(Math.floor(Date.now() / 1000), video.id);
      detectAlert(video, isNew);
      await cacheCover(video);
      ids.push(video.id);
      ok++;
    } catch (e) {
      errors.push(`${u} : ${(e as Error).message}`);
    }
    await sleep(500);
  }
  return { ok, errors, ids };
}

let discoveryTimer: NodeJS.Timeout | null = null;
let watchTimer: NodeJS.Timeout | null = null;

export function scheduleRefresh() {
  if (discoveryTimer) clearInterval(discoveryTimer);
  if (watchTimer) clearInterval(watchTimer);
  const s = getSettings();
  if (s.discoveryMinutes > 0) {
    discoveryTimer = setInterval(() => {
      runCollection({ discover: true, refresh: false }).catch((e) => log("découverte planifiée : " + (e as Error).message));
    }, s.discoveryMinutes * 60_000);
  }
  if (s.watchMinutes > 0) {
    runState.watch.nextAt = now() + s.watchMinutes * 60;
    watchTimer = setInterval(() => {
      runWatch().catch((e) => log("veille : " + (e as Error).message));
    }, s.watchMinutes * 60_000);
  } else {
    runState.watch.nextAt = null;
  }
}
