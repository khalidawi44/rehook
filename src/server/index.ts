// API Rehook + fichiers statiques (interface compilée, miniatures, rendus).
import { registerAvatar } from "./avatar/index.js";
import { miftahOutFile } from "./miftah-out.js";
import { diskInfo } from "./disk.js";
import { dismissTask, listTasks, registerTaskSource, taskEnd, taskFail, taskStart, type Task } from "./tasks.js";
import { inActiveChannel, retagChannel, tagItem, tagLegacy, type ScopeKind } from "./scope.js";
import { appendSound, beginSound, finishSound, recoverSounds, saveSoundCover } from "./sounds.js";
import "./env.js";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import express from "express";

// Une erreur imprévue ne doit pas tuer le serveur en silence : on la journalise et on continue.
const CRASH_LOG = path.join(process.cwd(), "data", "rehook.crash.log");
function logCrash(kind: string, e: unknown) {
  const msg = `${new Date().toISOString()} ${kind} : ${e instanceof Error ? e.stack ?? e.message : String(e)}\n`;
  console.error("[rehook]", kind, e);
  try {
    fs.mkdirSync(path.dirname(CRASH_LOG), { recursive: true });
    fs.appendFileSync(CRASH_LOG, msg);
  } catch {
    // disque indisponible
  }
}
process.on("unhandledRejection", (e) => logCrash("promesse rejetée", e));
process.on("uncaughtException", (e) => logCrash("exception non rattrapée", e));
import { z } from "zod";
import { createChannel, db, deleteChannel, ensureChannel, getSettings, listChannels, now, parseChannels, renameChannel, saveSettings, setActiveChannel, setFollow, upsertAccount, type AccountRow, type SnapshotRow, type VideoRow } from "./db.js";
import { feedCards, feedCategories, listCards, stats, toCard, type ListQuery } from "./metrics.js";
import { discoveryMode, importUrls, log, runCollection, runState, runWatch, scheduleRefresh } from "./collector.js";
import { listAlerts, markSeen, unseenCount } from "./alerts.js";
import { listPacks, loadPack } from "./packs/index.js";
import { CLOISON, cloisonnementComptes } from "./cloison.js";
import { allCaptures, appendCapture, beginCapture, deleteCapture, finishCapture, getConvertJob, listCaptures, recoverCaptures, registerCaptureFile, renameCapture, saveCapture, startCaptureConversion, listConvertJobs } from "./captures.js";
import { ensureChaineDirs, ensureSourceFile, lastSourceError, rangerAnciensDossiers, sourceState, videoTitle } from "./recreate/analyze.js";
import { MUSIC_DIR, CLIP_EFFECTS, startMontageFormats, allMusicFiles, erasePreview, saveEraseMask, deleteMusic, deleteSticker, getMontage, listMontages, listMusic, listStickers, montageSources, saveMusic, saveSticker, startMontage, montageToMusic, extractMusicFast, startMerge, getMergeJob, listMergeJobs, transcribeMontage, type ClipEffect, type MontageRequest } from "./montage.js";
import { ensureSourceFile as ensureSource } from "./recreate/analyze.js";
import { FFMPEG } from "./media.js";
import { execFile as execFileCb } from "node:child_process";
import { promisify as promisifyFn } from "node:util";
import { CAPTURES_DIR, listCaptures as listCapturesForExtract } from "./captures.js";
import { RENDERS_DIR as RENDERS, renderFile } from "./paths.js";
import { fetchTikTokProfile } from "./providers/tiktok-page.js";
import { removeDemo, seedDemo } from "./providers/demo.js";
import { createJob, deleteJob, dubJob, getJob, listJobs, retryJob } from "./recreate/index.js";
import { deleteProject, getProject, listProjects, saveProject } from "./projects.js";
import { speechSegments, thumbStrip, waveImage } from "./tools/media-analysis.js";
import { translateCues } from "./translate.js";
import { trends } from "./trends.js";
import { resolveYouTubeChannel } from "./providers/youtube.js";
import { generateIdeas, lastIdeas } from "./ideas.js";
import { listReminders } from "./reminders.js";
import { postizAnalytics } from "./publish.js";
import { imageProvider } from "./recreate/images.js";
import { voiceProvider } from "./recreate/voice.js";
import { COVERS_DIR, LEGACY_RENDERS_DIR, PUBLIC_DIR, RENDERS_DIR, ROOT } from "./paths.js";
import { authEnabled, installAuth } from "./auth.js";
import { CLIPS_DIR as MIFTAH_CLIPS, miftahJobs, registerMiftah } from "./miftah/index.js";
import { registerVoix } from "./voix/index.js";
import { registerEquipe } from "./miftah/equipe.js";
import { registerFacebook } from "./facebook.js";
import { registerFacebookRepub } from "./facebook-repub.js";
import { autoExitEnabled, busy, installLifecycle } from "./lifecycle.js";
import { applyUpdate, checkUpdate, scheduleUpdateChecks, updatable, updateState } from "./update.js";
import { generateTexts, getPublication, listPublications, postizChannels, postizEnabled, postizPublish, resolvePublishSource, savePublication, TextsSchema, type Publication, type PublishSource } from "./publish.js";

const app = express();
if (process.env.NICHE_BEHIND_PROXY === "1") app.set("trust proxy", 1);
app.use(express.urlencoded({ extended: false, limit: "64kb" }));
installAuth(app);
app.use(express.json({ limit: "1mb" }));
installLifecycle(app);

const asyncRoute =
  (fn: (req: express.Request, res: express.Response) => Promise<void>) =>
  (req: express.Request, res: express.Response) =>
    fn(req, res).catch((e: Error) => {
      console.error("[rehook]", e);
      res.status(500).json({ error: e.message });
    });

// ---- Tableau de bord ---------------------------------------------------------

function lanUrls(port: number): string[] {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list ?? []) {
      if (i.family === "IPv4" && !i.internal) out.push(`http://${i.address}:${port}`);
    }
  }
  return out;
}

app.get("/api/stats", (req, res) => {
  const port = Number(process.env.PORT ?? 3001);
  res.json({
    ...stats(),
    lanUrls: lanUrls(port),
    appPort: port,
    devPort: req.get("host")?.includes(":5173") ? 5173 : null,
    unseenAlerts: unseenCount(),
    update: { available: updateState.available, phase: updateState.phase, changes: updateState.changes, current: updateState.current.slice(0, 7), checkedAt: updateState.checkedAt },
    settings: getSettings(),
    run: runState,
    providers: {
      discovery: discoveryMode(),
      images: imageProvider(),
      voice: voiceProvider(),
      anthropic: !!process.env.ANTHROPIC_API_KEY,
      telegram: !!(process.env.NICHE_TELEGRAM_BOT_TOKEN && process.env.NICHE_TELEGRAM_CHAT_ID),
      auth: authEnabled(),
      postiz: !!process.env.POSTIZ_API_KEY,
      autoExit: autoExitEnabled(),
      updatable: updatable(),
    },
  });
});

const ListSchema = z.object({
  view: z.enum(["viral", "all", "favorites"]).default("viral"),
  period: z.enum(["24h", "3d", "7d", "all"]).default("24h"),
  duration: z.enum(["all", "short", "medium", "long", "xlong"]).default("all"),
  sort: z.enum(["views", "vph", "growth", "engagement", "recent", "score"]).default("views"),
  unfollowed: z.enum(["0", "1"]).default("0"),
  followed: z.enum(["0", "1"]).optional(),
  imported: z.enum(["0", "1"]).optional(),
  q: z.string().default(""),
  accountId: z.coerce.number().optional(),
});

app.get("/api/videos", (req, res) => {
  const parsed = ListSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: "Filtres invalides" });
  const q: ListQuery = { ...parsed.data, unfollowed: parsed.data.unfollowed === "1", followed: parsed.data.followed === "1", imported: parsed.data.imported === "1" };
  res.json(listCards(q));
});

app.get("/api/videos/:id", (req, res) => {
  const video = db.prepare("SELECT * FROM videos WHERE id = ?").get(Number(req.params.id)) as VideoRow | undefined;
  if (!video) return res.status(404).json({ error: "Vidéo introuvable" });
  const account = db.prepare("SELECT * FROM accounts WHERE id = ?").get(video.account_id) as AccountRow;
  const snaps = db.prepare("SELECT * FROM snapshots WHERE video_id = ? ORDER BY captured_at DESC LIMIT 50").all(video.id) as SnapshotRow[];
  res.json({ ...toCard(video, account, snaps), snapshots: snaps.reverse() });
});

// État du fichier d'origine (vidéos longues importées : téléchargement en cours, avancement).
app.get("/api/videos/:id/source-state", (req, res) => {
  const video = db.prepare("SELECT * FROM videos WHERE id = ?").get(Number(req.params.id)) as VideoRow | undefined;
  if (!video) return void res.status(404).json({ error: "Vidéo introuvable" });
  const s = sourceState(video);
  if (!s.ready && !s.downloading && req.query.start) void ensureSourceFile(video, (l) => console.warn("[rehook]", l));
  res.json(req.query.start && !s.ready && !s.error ? { ...s, downloading: true } : s);
});
// Lecteur intégré : le fichier mp4 d'origine (sans les sous-titres du lecteur TikTok).
app.get(
  "/api/videos/:id/media",
  asyncRoute(async (req, res) => {
    const video = db.prepare("SELECT * FROM videos WHERE id = ?").get(Number(req.params.id)) as VideoRow | undefined;
    if (!video) return void res.status(404).json({ error: "Vidéo introuvable" });
    // Hors TikTok (fichiers parfois très longs) : on n'attend pas la fin du téléchargement, la page suit l'avancement.
    const job = ensureSourceFile(video, (l) => console.warn("[rehook]", l));
    const file = /tiktok\.com/.test(video.url) ? await job : await Promise.race([job, new Promise<null>((r) => setTimeout(() => r(null), 15_000))]);
    if (!file && sourceState(video).downloading) return void res.status(202).json({ downloading: true, pct: sourceState(video).pct });
    if (!file) return void res.status(404).json({ error: lastSourceError.get(video.id) ?? "Vidéo d'origine indisponible (démo, ou le site a refusé le fichier)" });
    if (req.query.download) {
      // Téléchargement pour monter ailleurs (CapCut, éditeur TikTok) : nom de fichier lisible.
      const name = `${videoTitle(video)}.mp4`;
      return void res.download(file, name);
    }
    res.sendFile(file, { acceptRanges: true, headers: { "Content-Type": "video/mp4", "Cache-Control": "private, max-age=3600" } });
  }),
);

// ---- Fil façon TikTok ---------------------------------------------------------
app.get("/api/feed", (req, res) => {
  const category = String(req.query.category ?? "");
  const limit = Math.min(60, Math.max(1, Number(req.query.limit ?? 24)));
  res.json({ cards: feedCards(category, limit), categories: feedCategories() });
});
app.post("/api/feed/seen", (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0) as number[];
  if (ids.length) db.prepare(`UPDATE videos SET seen_at = COALESCE(seen_at, ?) WHERE id IN (${ids.map(() => "?").join(",")})`).run(now(), ...ids);
  res.json({ ok: true, n: ids.length });
});
app.post("/api/feed/reset", (_req, res) => {
  const r = db.prepare("UPDATE videos SET seen_at = NULL").run();
  res.json({ ok: true, n: Number(r.changes) });
});

app.post("/api/videos/:id/favorite", (req, res) => {
  db.prepare("UPDATE videos SET favorite = CASE favorite WHEN 1 THEN 0 ELSE 1 END WHERE id = ?").run(Number(req.params.id));
  const v = db.prepare("SELECT favorite FROM videos WHERE id = ?").get(Number(req.params.id)) as { favorite: number } | undefined;
  res.json({ favorite: !!v?.favorite });
});

app.delete("/api/videos/:id", (req, res) => {
  db.prepare("DELETE FROM videos WHERE id = ?").run(Number(req.params.id));
  res.json({ ok: true });
});

app.post(
  "/api/import",
  asyncRoute(async (req, res) => {
    const urls = z.array(z.string()).parse(req.body?.urls ?? []);
    const text = typeof req.body?.text === "string" ? req.body.text : "";
    const all = [...urls, ...text.split(/\s+/)].map((u) => u.trim()).filter((u) => /^https?:\/\/\S+\.\S+/i.test(u));
    if (!all.length) return void res.status(400).json({ error: "Aucun lien reconnu (il doit commencer par https://)" });
    const t = taskStart("import", all.length > 1 ? `Import de ${all.length} liens` : `Import : ${all[0].slice(0, 80)}`, "Montage, chutier Vidéos (et « Mes imports »)");
    try {
      const r = await importUrls(all);
      if (r.ok) taskEnd(t, r.errors.length ? { error: r.errors[0] } : {});
      else taskFail(t, r.errors[0] ?? "Import impossible");
      res.json(r);
    } catch (e) {
      taskFail(t, (e as Error).message);
      throw e;
    }
  }),
);

// ---- Centre des tâches ---------------------------------------------------------
app.get("/api/tasks", (_req, res) => res.json(listTasks()));
app.get("/api/disk", (_req, res) => res.json(diskInfo()));
app.post("/api/tasks/:id/dismiss", (req, res) => {
  dismissTask(String(req.params.id));
  res.json({ ok: true });
});
registerTaskSource(() =>
  listMontages().map((j): Task => ({
    id: `m${j.id}`,
    kind: j.kind && j.kind !== "video" ? "son" : "export",
    label: `Export « ${j.name} »${j.kind && j.kind !== "video" ? ` (${j.kind.toUpperCase()})` : ""}`,
    status: j.status,
    progress: j.progress,
    startedAt: j.createdAt * 1000,
    endedAt: null,
    error: j.error,
    url: j.url,
    where: j.output ?? (j.miftah ? "À la racine du dossier Miftâh" : "Montage, onglet Export"),
  })),
);
registerTaskSource(() =>
  listMergeJobs().map((j): Task => ({ id: `f${j.id}`, kind: "fusion", label: `Fusion « ${j.name ?? "fusion"} »`, status: j.status, progress: j.progress, startedAt: j.startedAt ?? Date.now(), endedAt: j.endedAt ?? null, error: j.error, url: null, where: "Montage, chutier Enregistrements" })),
);
registerTaskSource(() =>
  listConvertJobs().map((j): Task => ({ id: `c${j.id}`, kind: "conversion", label: `${j.copied ? "Mise en place" : "Conversion"} de « ${j.name ?? "vidéo"} »`, status: j.status, progress: j.progress, startedAt: j.startedAt ?? Date.now(), endedAt: j.endedAt ?? null, error: j.error, url: j.capture?.url ?? null, where: "Montage, chutier Enregistrements" })),
);
registerTaskSource(() =>
  miftahJobs()
    .filter((j) => j.status !== "attente")
    .map((j): Task => ({ id: `s${j.id}`, kind: "rendu", label: `Studio Miftâh : « ${j.request.title} »`, status: j.status === "en cours" ? "running" : j.status === "terminé" ? "done" : "error", progress: j.progress, startedAt: j.createdAt, endedAt: null, error: j.status === "erreur" ? j.log[j.log.length - 1] ?? "erreur" : null, url: j.video ? `/renders/${j.video}` : null, where: j.exportedTo ?? "Studio Miftâh" })),
);

app.post(
  "/api/refresh",
  asyncRoute(async (req, res) => {
    if (runState.running) return void res.json({ started: false, message: "Relevé déjà en cours" });
    runCollection({ discover: req.body?.discover ?? true, refresh: req.body?.refresh ?? true }).catch(() => {});
    res.json({ started: true });
  }),
);

// ---- Comptes -----------------------------------------------------------------

app.get("/api/accounts", (_req, res) => {
  const rows = db
    .prepare(
      `SELECT a.*, COUNT(v.id) AS videos,
              (SELECT MAX(s.views) FROM snapshots s JOIN videos v2 ON v2.id = s.video_id WHERE v2.account_id = a.id) AS max_views,
              (SELECT AVG(m.views) FROM (SELECT MAX(s.views) AS views FROM videos v3 JOIN snapshots s ON s.video_id = v3.id WHERE v3.account_id = a.id GROUP BY v3.id) m) AS avg_views
       FROM accounts a LEFT JOIN videos v ON v.account_id = a.id
       GROUP BY a.id ORDER BY a.followed DESC, videos DESC`,
    )
    .all() as (AccountRow & { videos: number })[];
  const channel = getSettings().activeChannel;
  // Cloisonnement : on ne montre que les comptes suivis dans cette chaîne ou qui y ont des vidéos.
  const here = new Set((db.prepare("SELECT DISTINCT account_id FROM videos WHERE channel_id = ?").all(channel) as { account_id: number }[]).map((r) => r.account_id));
  const count = db.prepare("SELECT COUNT(*) AS n FROM videos WHERE account_id = ? AND channel_id = ?");
  res.json(
    rows
      .filter((a) => parseChannels(a.channels).includes(channel) || here.has(a.id))
      .map((a) => ({ ...a, videos: (count.get(a.id, channel) as { n: number }).n, followed: parseChannels(a.channels).includes(channel) ? 1 : 0, followedElsewhere: 0 })),
  );
});

app.post(
  "/api/accounts",
  asyncRoute(async (req, res) => {
    const raw = String(req.body?.handle ?? "").trim();
    // Chaîne YouTube : un lien youtube.com, ou « yt:pseudo ».
    if (/youtube\.com|youtu\.be|^yt:|^youtube:/i.test(raw)) {
      const ch = await resolveYouTubeChannel(raw.replace(/^(yt|youtube):/i, ""));
      const acc = upsertAccount({ handle: ch.handle, nickname: ch.title, avatarUrl: ch.avatarUrl }, "youtube");
      db.prepare("UPDATE accounts SET external_id = ? WHERE id = ?").run(ch.channelId, acc.id);
      setFollow(acc.id, getSettings().activeChannel, true);
      return void res.json({ ...acc, followed: 1 });
    }
    const handle = raw.replace(/^@/, "").replace(/^https?:\/\/(www\.)?tiktok\.com\/@?/i, "").split(/[/?]/)[0].trim();
    if (!handle) return void res.status(400).json({ error: "Pseudo manquant" });
    let info: Parameters<typeof upsertAccount>[0] = { handle };
    try {
      info = await fetchTikTokProfile(handle);
    } catch (e) {
      console.warn("[rehook] profil :", (e as Error).message);
    }
    const acc = upsertAccount(info);
    setFollow(acc.id, getSettings().activeChannel, true);
    res.json({ ...acc, followed: 1 });
  }),
);

app.patch("/api/accounts/:id", (req, res) => {
  setFollow(Number(req.params.id), getSettings().activeChannel, !!req.body?.followed);
  res.json({ ok: true });
});

app.delete("/api/accounts/:id", (req, res) => {
  db.prepare("DELETE FROM accounts WHERE id = ?").run(Number(req.params.id));
  res.json({ ok: true });
});

// Actions de masse : supprimer la sélection, ne garder que la sélection, ou se désabonner de la sélection.
app.post("/api/accounts/bulk", (req, res) => {
  const action = String(req.body?.action ?? "");
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0) as number[];
  if (!["delete", "keep", "unfollow"].includes(action)) return void res.status(400).json({ error: "Action inconnue" });
  if (!ids.length) return void res.status(400).json({ error: "Aucun compte sélectionné" });
  const marks = ids.map(() => "?").join(",");
  let changes = 0;
  if (action === "delete") changes = Number(db.prepare(`DELETE FROM accounts WHERE id IN (${marks})`).run(...ids).changes);
  else if (action === "keep") changes = Number(db.prepare(`DELETE FROM accounts WHERE id NOT IN (${marks})`).run(...ids).changes);
  else {
    for (const id of ids) setFollow(id, getSettings().activeChannel, false);
    changes = ids.length;
  }
  res.json({ ok: true, changes });
});

// ---- Chaînes (espaces de travail) --------------------------------------------
app.get("/api/channels", (_req, res) => res.json(listChannels()));
app.post(
  "/api/channels",
  asyncRoute(async (req, res) => {
    const name = String(req.body?.name ?? "").trim();
    if (!name) return void res.status(400).json({ error: "Nom manquant" });
    const ch = createChannel(name);
    ensureChaineDirs();
    const pack = String(req.body?.pack ?? "");
    if (pack) await loadPack(pack, log, true, ch.id);
    scheduleRefresh();
    res.json({ channel: ch, ...listChannels() });
  }),
);
app.post("/api/channels/:id/activate", (req, res) => {
  if (!setActiveChannel(String(req.params.id))) return void res.status(404).json({ error: "Chaîne inconnue" });
  scheduleRefresh();
  res.json(listChannels());
});
app.put("/api/channels/:id", (req, res) => {
  if (!renameChannel(String(req.params.id), String(req.body?.name ?? ""))) return void res.status(404).json({ error: "Chaîne inconnue" });
  ensureChaineDirs();
  res.json(listChannels());
});
app.delete("/api/channels/:id", (req, res) => {
  if (!deleteChannel(String(req.params.id))) return void res.status(400).json({ error: "Impossible : chaîne inconnue ou dernière chaîne" });
  // Ses sons, enregistrements et projets ne disparaissent pas : ils passent dans la chaîne restante.
  retagChannel(String(req.params.id), getSettings().activeChannel);
  scheduleRefresh();
  res.json(listChannels());
});

// ---- Réglages ----------------------------------------------------------------

app.get("/api/settings", (_req, res) => res.json(getSettings()));

const SettingsSchema = z.object({
  hashtags: z.array(z.string()).optional(),
  keywords: z.array(z.string()).optional(),
  viralMinViews: z.number().min(0).optional(),
  viralMinViewsPerHour: z.number().min(0).optional(),
  viralOutlierFactor: z.number().min(1).optional(),
  discoveryMinutes: z.number().min(0).optional(),
  watchMinutes: z.number().min(0).optional(),
  watchHours: z.number().min(1).max(720).optional(),
  alertMinViews: z.number().min(0).optional(),
  alertMinViewsPerHour: z.number().min(0).optional(),
  videosPerSource: z.number().min(1).max(200).optional(),
  videosPerAccount: z.number().min(1).max(300).optional(),
  language: z.string().optional(),
  feedEnabled: z.boolean().optional(),
  topic: z.array(z.string().max(40)).max(20).optional(),
});

app.put("/api/settings", (req, res) => {
  const parsed = SettingsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Réglages invalides" });
  const clean = { ...parsed.data };
  if (clean.hashtags) clean.hashtags = clean.hashtags.map((h) => h.replace(/^#/, "").trim().toLowerCase()).filter(Boolean);
  if (clean.keywords) clean.keywords = clean.keywords.map((k) => k.trim()).filter(Boolean);
  const next = saveSettings(clean);
  scheduleRefresh();
  res.json(next);
});

// ---- Veille et alertes -------------------------------------------------------

app.get("/api/alerts", (_req, res) => res.json(listAlerts()));
app.post("/api/alerts/seen", (req, res) => {
  markSeen(req.body?.id ? Number(req.body.id) : undefined);
  res.json({ unseen: unseenCount() });
});
app.post(
  "/api/watch",
  asyncRoute(async (_req, res) => {
    if (runState.watch.running || runState.running) return void res.json({ started: false });
    runWatch().catch(() => {});
    res.json({ started: true });
  }),
);

// ---- Packs de démarrage ------------------------------------------------------

app.get("/api/packs", (_req, res) => res.json(listPacks().map(({ name, title, description, accounts, hashtags, videos }) => ({ name, title, description, accounts: accounts.length, hashtags, videos: videos.length }))));
app.post(
  "/api/packs/:name",
  asyncRoute(async (req, res) => {
    const r = await loadPack(String(req.params.name), log);
    scheduleRefresh();
    runCollection({ discover: true, refresh: false }).catch(() => {});
    res.json(r);
  }),
);

app.post("/api/demo", (req, res) => {
  if (req.body?.remove) return res.json({ removed: removeDemo() });
  res.json({ added: seedDemo() });
});

// ---- Recréations -------------------------------------------------------------

const JobOptionsSchema = z.object({
  twist: z.string().max(2000).optional(),
  language: z.string().optional(),
  targetSeconds: z.number().min(10).max(180).optional(),
  sceneCount: z.number().min(3).max(12).optional(),
  images: z.string().optional(),
  voice: z.string().optional(),
  music: z.string().nullable().optional(),
  captionStyle: z.enum(["karaoke", "block"]).optional(),
  handle: z.string().max(60).optional(),
  reuseBrief: z.boolean().optional(),
  backgroundCapture: z.string().nullable().optional(),
  translateTo: z.string().max(5).nullable().optional(),
});

registerMiftah(app);
registerVoix(app);
registerAvatar(app);
setTimeout(() => {
  try {
    const n = rangerAnciensDossiers();
    if (n) console.log(`[rehook] ${n} dossier(s) de vidéos rangé(s) à leur nom`);
  } catch (e) {
    console.warn("[rehook] rangement des vidéos :", (e as Error).message);
  }
}, 3000);
registerEquipe(app);
registerFacebook(app);
registerFacebookRepub(app, log);

app.post("/api/recreate", (req, res) => {
  const videoId = Number(req.body?.videoId);
  if (!videoId) return res.status(400).json({ error: "videoId manquant" });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(400).json({ error: "ANTHROPIC_API_KEY manquante dans .env : impossible d'écrire le script" });
  const parsed = JobOptionsSchema.safeParse(req.body?.options ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Options invalides" });
  res.json(createJob(videoId, parsed.data));
});

app.get("/api/jobs", (_req, res) => res.json(listJobs()));
app.get("/api/jobs/:id", (req, res) => {
  const job = getJob(Number(req.params.id));
  if (!job) return res.status(404).json({ error: "Tâche introuvable" });
  res.json(job);
});
app.post("/api/jobs/:id/retry", (req, res) => {
  const parsed = JobOptionsSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Options invalides" });
  const job = retryJob(Number(req.params.id), parsed.data);
  if (!job) return res.status(404).json({ error: "Tâche introuvable" });
  res.json(job);
});
app.delete("/api/jobs/:id", (req, res) => res.json({ ok: deleteJob(Number(req.params.id)) }));
app.post("/api/jobs/:id/dub", (req, res) => {
  const to = String(req.body?.to ?? "").slice(0, 5);
  if (!to) return res.status(400).json({ error: "Langue manquante" });
  const job = dubJob(Number(req.params.id), to);
  if (!job) return res.status(404).json({ error: "Tâche introuvable ou sans script" });
  res.json(job);
});

// ---- Enregistrements d'écran -------------------------------------------------

app.get("/api/captures", (_req, res) => res.json(listCaptures()));
app.post(
  "/api/captures",
  express.raw({ type: ["video/*", "application/octet-stream"], limit: "2gb" }),
  asyncRoute(async (req, res) => {
    const body = req.body as Buffer;
    if (!body?.length) return void res.status(400).json({ error: "Fichier vide" });
    if (req.query.async === "1") {
      const job = startCaptureConversion(body, String(req.query.name ?? ""), Number(req.query.durationS ?? 0));
      return void res.json({ jobId: job.id });
    }
    res.json(await saveCapture(body, String(req.query.name ?? "")));
  }),
);
// Enregistrement au fil de l'eau : début, morceaux toutes les 2 secondes, fin. Rien à « garder » à la main.
app.post("/api/captures/live", (req, res) => res.json(beginCapture(String(req.body?.name ?? ""))));
app.post("/api/captures/live/:id/chunk", express.raw({ type: () => true, limit: "200mb" }), (req, res) => {
  const body = req.body as Buffer;
  if (!Buffer.isBuffer(body) || !body.length) return void res.status(400).json({ error: "Morceau vide" });
  if (!appendCapture(String(req.params.id), body)) return void res.status(404).json({ error: "Enregistrement inconnu ou déjà terminé" });
  res.json({ ok: true });
});
app.post(
  "/api/captures/live/:id/finish",
  asyncRoute(async (req, res) => {
    const c = await finishCapture(String(req.params.id), Number(req.body?.durationS ?? 0), String(req.body?.name ?? ""));
    if (!c) return void res.status(404).json({ error: "Enregistrement vide ou inconnu" });
    res.json(c);
  }),
);
app.put("/api/captures/:id", (req, res) => res.json({ ok: renameCapture(String(req.params.id), String(req.body?.name ?? "")) }));
app.get("/api/captures/jobs/:id", (req, res) => {
  const j = getConvertJob(String(req.params.id));
  if (!j) return res.status(404).json({ error: "Conversion introuvable" });
  res.json(j);
});
app.delete("/api/captures/:id", (req, res) => res.json({ ok: deleteCapture(String(req.params.id)) }));

// ---- Montage -----------------------------------------------------------------

app.get("/api/montage/sources", asyncRoute(async (_req, res) => void res.json(await montageSources())));
// Gomme : le masque peint sur l'aperçu, puis un aperçu du résultat sur l'image courante.
app.post("/api/montage/mask", express.raw({ type: () => true, limit: "20mb" }), (req, res) => {
  const body = req.body as Buffer;
  if (!Buffer.isBuffer(body) || body.length < 50 || body.subarray(1, 4).toString() !== "PNG") return void res.status(400).json({ error: "Masque illisible" });
  res.json({ file: saveEraseMask(body) });
});
app.post(
  "/api/montage/erase-preview",
  express.raw({ type: () => true, limit: "30mb" }),
  asyncRoute(async (req, res) => {
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || !body.length) return void res.status(400).json({ error: "Image manquante" });
    const out = await erasePreview(body, String(req.query.mask ?? ""));
    if (!out) return void res.status(404).json({ error: "Masque introuvable" });
    res.type("image/jpeg").send(out);
  }),
);
// Vidéo finale + déclinaisons dans d'autres formats (TikTok, YouTube, carré…).
app.post(
  "/api/montage/formats",
  asyncRoute(async (req, res) => {
    const parsed = parseMontage(req.body?.montage);
    if (typeof parsed === "string") return void res.status(400).json({ error: parsed });
    const formats = z.array(z.object({ w: z.number().min(16).max(4096), h: z.number().min(16).max(4096), label: z.string().max(60) })).max(8).safeParse(req.body?.formats ?? []);
    const mode = z.enum(["blur", "crop", "bars"]).safeParse(req.body?.mode ?? "blur");
    if (!formats.success || !mode.success) return void res.status(400).json({ error: "Formats invalides" });
    res.json(await startMontageFormats(parsed, formats.data, mode.data));
  }),
);
app.get("/api/montage", (_req, res) => res.json(inActiveChannel("montage", listMontages(), (m) => m.id)));
app.get("/api/montage/:id", (req, res) => {
  const j = getMontage(String(req.params.id));
  if (!j) return res.status(404).json({ error: "Export introuvable" });
  res.json(j);
});
const ClipSourceSchema = z.object({ kind: z.enum(["video", "capture", "render"]), id: z.string() });
const ClipSchema = z.object({
  source: ClipSourceSchema,
  inS: z.number().min(0),
  outS: z.number().min(0),
  mute: z.boolean().optional(),
  volume: z.number().min(0).max(4).optional(),
  speed: z.number().min(0.25).max(4).optional(),
  effects: z.array(z.enum(CLIP_EFFECTS as [ClipEffect, ...ClipEffect[]])).optional(),
  smartCrop: z.boolean().optional(),
  reverse: z.boolean().optional(),
  rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
  flipH: z.boolean().optional(),
  flipV: z.boolean().optional(),
  adjust: z
    .object({
      brightness: z.number().min(-1).max(1).optional(),
      contrast: z.number().min(0).max(3).optional(),
      saturation: z.number().min(0).max(3).optional(),
      gamma: z.number().min(0.1).max(10).optional(),
      temperature: z.number().min(-1).max(1).optional(),
      hue: z.number().min(-180).max(180).optional(),
      sharpen: z.number().min(-2).max(3).optional(),
      opacity: z.number().min(0).max(1).optional(),
    })
    .nullable()
    .optional(),
  zoom: z.object({ start: z.number().min(1).max(4), end: z.number().min(1).max(4), x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).nullable().optional(),
  freeze: z.object({ at: z.enum(["start", "end"]), durationS: z.number().min(0).max(10) }).nullable().optional(),
  audio: z
    .object({
      fadeInS: z.number().min(0).max(10).optional(),
      fadeOutS: z.number().min(0).max(10).optional(),
      denoise: z.boolean().optional(),
      pitch: z.number().min(-12).max(12).optional(),
      boost: z.boolean().optional(),
      bass: z.number().min(-20).max(20).optional(),
      treble: z.number().min(-20).max(20).optional(),
      echo: z.boolean().optional(),
    })
    .nullable()
    .optional(),
  chroma: z.object({ color: z.string().max(9), similarity: z.number().min(0.01).max(1), blend: z.number().min(0).max(1), bgColor: z.string().max(9).optional(), background: ClipSourceSchema.nullable().optional() }).nullable().optional(),
  mask: z.enum(["none", "circle", "rounded", "heart", "star", "diamond"]).optional(),
  erase: z.string().regex(/^m-[a-z0-9]{6,24}\.png$/).nullable().optional(),
  erases: z.array(z.object({ mask: z.string().regex(/^m-[a-z0-9]{6,24}\.png$/), start: z.number().min(0), end: z.number().min(0) })).max(200).optional(),
  joinNext: z.object({ type: z.string().max(30), durationS: z.number().min(0).max(3) }).nullable().optional(),
});
const OverlaySchema = z.object({
  id: z.string().max(40),
  kind: z.enum(["image", "video"]),
  file: z.string().max(200).optional(),
  source: ClipSourceSchema.optional(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0.02).max(1),
  start: z.number().min(0),
  end: z.number().min(0),
  opacity: z.number().min(0).max(1).optional(),
  rotate: z.number().min(-360).max(360).optional(),
  mute: z.boolean().optional(),
  shape: z.enum(["rect", "circle", "rounded"]).optional(),
  h: z.number().min(0.02).max(1).optional(),
  flipH: z.boolean().optional(),
  flipV: z.boolean().optional(),
  bg: z.object({ color: z.string().max(9), pad: z.number().min(0).max(0.4) }).nullable().optional(),
  border: z.object({ color: z.string().max(9), size: z.number().min(0).max(0.2) }).nullable().optional(),
  removeBg: z.object({ color: z.string().max(9), tol: z.number().min(0.01).max(0.6) }).nullable().optional(),
});
const WordSchema = z.object({ text: z.string(), start: z.number(), end: z.number() });
const CueSchema = z.object({ id: z.string(), start: z.number(), end: z.number(), text: z.string().max(500), words: z.array(WordSchema) });
const StyleSchema = z.object({
  mode: z.enum(["karaoke", "block"]).optional(),
  position: z.enum(["bottom", "center", "top"]).optional(),
  size: z.number().min(20).max(300).optional(),
  font: z.string().max(60).optional(),
  color: z.string().max(9).optional(),
  highlight: z.string().max(9).optional(),
  outline: z.string().max(9).optional(),
  box: z.boolean().optional(),
  uppercase: z.boolean().optional(),
  maxWords: z.number().min(1).max(12).optional(),
  animation: z.enum(["none", "pop", "box", "bounce"]).optional(),
  emojis: z.boolean().optional(),
  y: z.number().min(0).max(1).optional(),
});
const TextSchema = z.object({
  id: z.string(),
  text: z.string().max(300),
  start: z.number().min(0),
  end: z.number().min(0),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  size: z.number().min(10).max(400),
  color: z.string().max(9),
  font: z.string().max(60),
  animation: z.enum(["none", "pop", "fade"]),
  outlineColor: z.string().max(9).optional(),
  outlineSize: z.number().min(0).max(40).optional(),
  bg: z.object({ color: z.string().max(9), opacity: z.number().min(0).max(1) }).nullable().optional(),
  shadow: z.boolean().optional(),
  rotate: z.number().min(-180).max(180).optional(),
  italic: z.boolean().optional(),
  upper: z.boolean().optional(),
});
const MontageSchema = z.object({
  name: z.string().max(80).optional(),
  clips: z.array(ClipSchema).max(80),
  width: z.number().min(16).max(4096),
  height: z.number().min(16).max(4096),
  fit: z.enum(["cover", "contain"]).default("cover"),
  fps: z.number().min(10).max(60).optional(),
  music: z
    .object({ file: z.string(), volume: z.number().min(0).max(2).optional(), startS: z.number().min(0).optional(), fadeInS: z.number().min(0).max(10).optional(), fadeOutS: z.number().min(0).max(10).optional(), duck: z.boolean().optional(), lenS: z.number().min(0).optional() })
    .nullable()
    .optional(),
  fadeS: z.number().min(0).max(5).optional(),
  transition: z.object({ type: z.string().max(30), durationS: z.number().min(0).max(2) }).nullable().optional(),
  subtitles: z.object({ cues: z.array(CueSchema).max(2000), style: StyleSchema }).nullable().optional(),
  texts: z.array(TextSchema).max(200).optional(),
  cover: z.object({ atS: z.number().min(0), title: z.string().max(120) }).nullable().optional(),
  overlays: z.array(OverlaySchema).max(40).optional(),
  padColor: z.string().max(9).optional(),
  outKind: z.enum(["video", "mp3", "wav"]).optional(),
  erases: z.array(z.object({ mask: z.string().regex(/^m-[a-z0-9]{6,24}\.png$/), start: z.number().min(0), end: z.number().min(0) })).max(100).optional(),
  sounds: z
    .array(z.object({ id: z.string().max(40), file: z.string().max(200), start: z.number().min(0), inS: z.number().min(0), outS: z.number().min(0), volume: z.number().min(0).max(3).optional(), fadeInS: z.number().min(0).max(20).optional(), fadeOutS: z.number().min(0).max(20).optional() }))
    .max(100)
    .optional(),
});
function parseMontage(body: unknown): MontageRequest | string {
  const parsed = MontageSchema.safeParse(body);
  if (!parsed.success) return "Montage invalide : " + parsed.error.issues.map((i) => i.path.join(".") + " " + i.message).join(", ");
  if (parsed.data.clips.some((c) => c.outS <= c.inS)) return "Un clip a une fin avant son début";
  if (parsed.data.sounds?.some((x) => x.outS <= x.inS)) return "Un son a une fin avant son début";
  if (!parsed.data.clips.length && !(parsed.data.outKind && parsed.data.outKind !== "video" && (parsed.data.music?.file || parsed.data.sounds?.length))) return "Ajoute au moins une vidéo, ou choisis une musique avec une sortie Son MP3 ou Son WAV";
  return parsed.data as MontageRequest;
}
app.post(
  "/api/montage",
  asyncRoute(async (req, res) => {
    const r = parseMontage(req.body);
    if (typeof r === "string") return void res.status(400).json({ error: r });
    res.json(await startMontage(r));
  }),
);
const mergeCaptures = new Map<string, unknown>();
app.post(
  "/api/montage/merge",
  asyncRoute(async (req, res) => {
    const r = parseMontage(req.body?.montage);
    if (typeof r === "string") return void res.status(400).json({ error: r });
    const name = String(req.body?.name ?? "fusion");
    const job = startMerge(
      r,
      async (file) => {
        const cap = await registerCaptureFile(file, name);
        mergeCaptures.set(job.id, cap);
      },
      name,
    );
    res.json(job);
  }),
);
app.get("/api/montage/merge/:id", (req, res) => {
  const j = getMergeJob(String(req.params.id));
  if (!j) return void res.status(404).json({ error: "Fusion introuvable" });
  res.json({ ...j, capture: mergeCaptures.get(j.id) ?? null });
});
app.post(
  "/api/montage/:id/to-music",
  asyncRoute(async (req, res) => {
    const r = await montageToMusic(String(req.params.id));
    tagItem("music", r.file);
    res.json(r);
  }),
);
app.post(
  "/api/montage/transcribe",
  asyncRoute(async (req, res) => {
    const r = parseMontage(req.body?.montage);
    if (typeof r === "string") return void res.status(400).json({ error: r });
    res.json(await transcribeMontage(r, typeof req.body?.language === "string" ? req.body.language : undefined, (l) => console.log("[rehook]", l)));
  }),
);

/** Fichier d'une source de montage (pour miniatures, onde, silences). */
async function sourceFile(kind: string, id: string): Promise<string | null> {
  if (kind === "video") {
    const v = db.prepare("SELECT * FROM videos WHERE id = ?").get(Number(id)) as VideoRow | undefined;
    return v ? ensureSource(v) : null;
  }
  if (kind === "capture") {
    const c = listCapturesForExtract().find((x) => x.id === id);
    return c ? path.join(CAPTURES_DIR, c.file) : null;
  }
  if (kind === "render") {
    const f = renderFile(`rehook-${Number(id)}.mp4`);
    return fs.existsSync(f) ? f : null;
  }
  return null;
}
app.get(
  "/api/media/thumbs/:kind/:id",
  asyncRoute(async (req, res) => {
    const f = await sourceFile(String(req.params.kind), String(req.params.id));
    if (!f) return void res.status(404).end();
    res.sendFile(await thumbStrip(f), { headers: { "Cache-Control": "private, max-age=86400" } });
  }),
);
app.get(
  "/api/media/wave/:kind/:id",
  asyncRoute(async (req, res) => {
    const f = await sourceFile(String(req.params.kind), String(req.params.id));
    const w = f ? await waveImage(f) : null;
    if (!w) return void res.status(404).end();
    res.sendFile(w, { headers: { "Cache-Control": "private, max-age=86400" } });
  }),
);
app.post(
  "/api/montage/silences",
  asyncRoute(async (req, res) => {
    const src = req.body?.source as { kind: string; id: string } | undefined;
    const f = src ? await sourceFile(src.kind, src.id) : null;
    if (!f) return void res.status(404).json({ error: "Source introuvable" });
    const inS = Number(req.body?.inS ?? 0);
    const outS = Number(req.body?.outS ?? 0);
    const thr = Number(req.body?.thresholdDb ?? -32);
    const min = Number(req.body?.minSilenceS ?? 0.45);
    res.json({ segments: await speechSegments(f, inS, outS > inS ? outS : inS + 1, thr, min) });
  }),
);
app.post(
  "/api/montage/translate-cues",
  asyncRoute(async (req, res) => {
    const cues = z.array(CueSchema).parse(req.body?.cues ?? []);
    const to = String(req.body?.to ?? "en").slice(0, 5);
    if (!process.env.ANTHROPIC_API_KEY) return void res.status(400).json({ error: "ANTHROPIC_API_KEY manquante" });
    res.json({ cues: await translateCues(cues, to, (l) => console.log("[rehook]", l)) });
  }),
);

// ---- Projets de montage ------------------------------------------------------

app.get("/api/projects", (_req, res) => res.json(listProjects()));
app.get("/api/projects/:id", (req, res) => {
  const p = getProject(String(req.params.id));
  if (!p) return res.status(404).json({ error: "Projet introuvable" });
  res.json(p);
});
app.post("/api/projects", (req, res) => {
  const name = String(req.body?.name ?? "Sans titre").slice(0, 80);
  res.json(saveProject({ id: typeof req.body?.id === "string" ? req.body.id : undefined, name, state: req.body?.state ?? {} }));
});
app.delete("/api/projects/:id", (req, res) => res.json({ ok: deleteProject(String(req.params.id)) }));

// ---- Tendances et planning ---------------------------------------------------

app.get("/api/trends", (req, res) => res.json(trends(Number(req.query.days ?? 7))));

// ---- Idées de vidéos à tourner -----------------------------------------------
let ideasRunning = false;
app.get("/api/ideas", (_req, res) => res.json({ running: ideasRunning, result: lastIdeas() }));
app.post(
  "/api/ideas",
  asyncRoute(async (req, res) => {
    if (ideasRunning) return void res.status(409).json({ error: "Des idées sont déjà en cours de génération" });
    ideasRunning = true;
    try {
      const r = await generateIdeas({ days: Number(req.body?.days ?? 7), count: Number(req.body?.count ?? 8), theme: String(req.body?.theme ?? "") }, log);
      res.json(r);
    } finally {
      ideasRunning = false;
    }
  }),
);
app.get("/api/reminders", (_req, res) => res.json(listReminders()));
app.get(
  "/api/publish/:key/analytics",
  asyncRoute(async (req, res) => {
    const p = getPublication(String(req.params.key));
    if (!p) return void res.status(404).json({ error: "Publication introuvable" });
    if (!postizEnabled()) return void res.json([]);
    res.json(await postizAnalytics(p, Number(req.query.days ?? 7)));
  }),
);

// ---- Musique -----------------------------------------------------------------

// Son studio : PCM reçu pendant l'enregistrement, rangé en WAV à la fin.
app.post("/api/sounds/live", (req, res) => res.json(beginSound(String(req.body?.name ?? ""), Number(req.body?.rate ?? 48000), Number(req.body?.channels ?? 2))));
app.post("/api/sounds/live/:id/chunk", express.raw({ type: () => true, limit: "200mb" }), (req, res) => {
  const body = req.body as Buffer;
  if (!Buffer.isBuffer(body) || !body.length) return void res.status(400).json({ error: "Morceau vide" });
  if (!appendSound(String(req.params.id), body)) return void res.status(404).json({ error: "Enregistrement inconnu" });
  res.json({ ok: true });
});
app.post(
  "/api/sounds/live/:id/finish",
  asyncRoute(async (req, res) => {
    const r = await finishSound(String(req.params.id), String(req.body?.name ?? ""));
    if (!r) return void res.status(404).json({ error: "Enregistrement vide ou inconnu" });
    res.json(r);
  }),
);
app.post("/api/music/:file/cover", express.raw({ type: () => true, limit: "20mb" }), (req, res) => {
  if (!saveSoundCover(String(req.params.file), req.body as Buffer)) return void res.status(404).json({ error: "Son introuvable" });
  res.json({ ok: true });
});
app.get("/api/music/:file/cover", (req, res) => {
  const f = path.join(MUSIC_DIR, path.basename(String(req.params.file)) + ".cover");
  if (!fs.existsSync(f)) return void res.status(404).end();
  res.sendFile(f, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-cache" } });
});
// Déplacer un son, un enregistrement ou un projet dans une autre chaîne.
app.post("/api/scope/move", (req, res) => {
  const kind = String(req.body?.kind ?? "") as ScopeKind;
  const id = String(req.body?.id ?? "");
  const channel = String(req.body?.channel ?? "");
  if (!["music", "capture", "project", "montage"].includes(kind) || !id) return void res.status(400).json({ error: "Élément inconnu" });
  if (!getSettings().channels.some((c) => c.id === channel)) return void res.status(404).json({ error: "Chaîne inconnue" });
  tagItem(kind, id, channel);
  res.json({ ok: true });
});
app.get("/api/music", asyncRoute(async (_req, res) => void res.json(await listMusic())));
app.post(
  "/api/music",
  express.raw({ type: ["audio/*", "video/*", "application/octet-stream"], limit: "500mb" }),
  asyncRoute(async (req, res) => {
    const body = req.body as Buffer;
    if (!body?.length) return void res.status(400).json({ error: "Fichier vide" });
    res.json(await saveMusic(body, String(req.query.name ?? "")));
  }),
);
app.delete("/api/music/:file", (req, res) => res.json({ ok: deleteMusic(String(req.params.file)) }));

// ---- Stickers et images pour les calques du montage ------------------------
app.get("/api/stickers", (_req, res) => res.json(listStickers()));
app.post(
  "/api/stickers",
  express.raw({ type: ["image/*", "application/octet-stream"], limit: "30mb" }),
  (req, res) => {
    const body = req.body as Buffer;
    if (!body?.length) return void res.status(400).json({ error: "Fichier vide" });
    const name = String(req.query.name ?? "sticker.png");
    if (!/\.(png|jpe?g|webp|gif)$/i.test(name)) return void res.status(400).json({ error: "Image attendue (png, jpg, webp ou gif)" });
    res.json(saveSticker(body, name));
  },
);
app.delete("/api/stickers/:file", (req, res) => res.json({ ok: deleteSticker(String(req.params.file)) }));
/** Extrait la bande son d'un clip (vidéo relevée, enregistrement, rendu) vers la bibliothèque musique. */
app.post(
  "/api/music/extract",
  asyncRoute(async (req, res) => {
    const src = req.body?.source as { kind: string; id: string } | undefined;
    if (!src?.kind || !src?.id) return void res.status(400).json({ error: "Source manquante" });
    let file: string | null = null;
    if (src.kind === "video") {
      const v = db.prepare("SELECT * FROM videos WHERE id = ?").get(Number(src.id)) as VideoRow | undefined;
      file = v ? await ensureSource(v) : null;
    } else if (src.kind === "capture") {
      const c = listCapturesForExtract().find((x) => x.id === src.id);
      file = c ? path.join(CAPTURES_DIR, c.file) : null;
    } else if (src.kind === "render") {
      file = renderFile(`rehook-${Number(src.id)}.mp4`);
    }
    if (!file || !fs.existsSync(file)) return void res.status(404).json({ error: "Fichier source introuvable" });
    const inS = Number(req.body?.inS ?? 0);
    const outS = Number(req.body?.outS ?? 0);
    res.json(await extractMusicFast(file, String(req.body?.name ?? "son extrait"), inS, outS));
  }),
);

// ---- Publication -------------------------------------------------------------

const SourceSchema = z.object({ kind: z.enum(["montage", "render", "capture"]), id: z.string() });
const pubKey = (s: PublishSource) => `${s.kind}-${s.id}`;
function ensurePublication(src: PublishSource): Publication {
  const existing = getPublication(pubKey(src));
  const r = resolvePublishSource(src);
  const t = now();
  const p: Publication = existing ?? { key: pubKey(src), source: src, file: r.file, url: r.url, createdAt: t, updatedAt: t, language: "fr", hint: "", context: r.context, texts: null, sent: [] };
  p.file = r.file;
  p.url = r.url;
  if (!existing) savePublication(p);
  return p;
}
app.get("/api/publish", (_req, res) => res.json(listPublications()));
app.post("/api/publish/get", (req, res) => {
  const parsed = SourceSchema.safeParse(req.body?.source);
  if (!parsed.success) return res.status(400).json({ error: "Source invalide" });
  try {
    res.json(ensurePublication(parsed.data));
  } catch (e) {
    res.status(404).json({ error: (e as Error).message });
  }
});
app.post(
  "/api/publish/texts",
  asyncRoute(async (req, res) => {
    const parsed = SourceSchema.safeParse(req.body?.source);
    if (!parsed.success) return void res.status(400).json({ error: "Source invalide" });
    if (!process.env.ANTHROPIC_API_KEY) return void res.status(400).json({ error: "ANTHROPIC_API_KEY manquante : impossible de rédiger les textes" });
    const p = ensurePublication(parsed.data);
    p.hint = String(req.body?.hint ?? "").slice(0, 500);
    p.language = String(req.body?.language ?? "fr").slice(0, 5);
    p.texts = await generateTexts(p, String(req.body?.extra ?? "").slice(0, 1000), (l) => console.log("[rehook]", l));
    p.updatedAt = now();
    savePublication(p);
    res.json(p);
  }),
);
app.put("/api/publish/:key", (req, res) => {
  const p = getPublication(String(req.params.key));
  if (!p) return res.status(404).json({ error: "Publication introuvable" });
  const parsed = TextsSchema.safeParse(req.body?.texts);
  if (!parsed.success) return res.status(400).json({ error: "Textes invalides" });
  p.texts = parsed.data;
  p.updatedAt = now();
  savePublication(p);
  res.json(p);
});
app.get(
  "/api/publish/channels",
  asyncRoute(async (_req, res) => {
    try {
      res.json({ enabled: postizEnabled(), channels: await postizChannels() });
    } catch (e) {
      res.json({ enabled: postizEnabled(), channels: [], error: (e as Error).message });
    }
  }),
);
app.post(
  "/api/publish/:key/send",
  asyncRoute(async (req, res) => {
    const p = getPublication(String(req.params.key));
    if (!p) return void res.status(404).json({ error: "Publication introuvable" });
    if (!postizEnabled()) return void res.status(400).json({ error: "POSTIZ_API_KEY manquante dans .env" });
    const ids = z.array(z.string()).parse(req.body?.channels ?? []);
    const all = await postizChannels();
    const chosen = all.filter((c) => ids.includes(c.id));
    if (!chosen.length) return void res.status(400).json({ error: "Aucun réseau choisi" });
    res.json(await postizPublish(p, chosen, typeof req.body?.when === "string" ? req.body.when : null, (l) => console.log("[rehook]", l)));
  }),
);

// ---- Mise à jour depuis l'outil ----------------------------------------------

app.get("/api/update", asyncRoute(async (req, res) => void res.json(req.query.check ? await checkUpdate() : updateState)));
app.post(
  "/api/update/apply",
  asyncRoute(async (_req, res) => {
    res.json({ started: true });
    applyUpdate().catch(() => {});
  }),
);

// ---- Fichiers ----------------------------------------------------------------

app.use("/covers", express.static(COVERS_DIR, { maxAge: "7d" }));
app.use("/renders", express.static(RENDERS_DIR, { acceptRanges: true }));
if (LEGACY_RENDERS_DIR !== RENDERS_DIR) app.use("/renders", express.static(LEGACY_RENDERS_DIR, { acceptRanges: true }));
// Exports du compte Miftâh rangés à la racine du dossier Miftâh du PC (seulement les fichiers de la racine).
app.get("/miftah-out/:file", (req, res) => {
  const f = miftahOutFile(String(req.params.file));
  if (!f) return void res.status(404).end();
  res.sendFile(f, { acceptRanges: true });
});
app.use("/public/miftah-clips", express.static(MIFTAH_CLIPS, { acceptRanges: true }));
app.use("/public", express.static(PUBLIC_DIR));

const dist = path.join(ROOT, "dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/.*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

// Recentrage demandé le 06/11/2026 : ne garder que son propre compte, passer aux niches
// musique viking et femmes glamour. Exécuté une seule fois (marqué dans les réglages).
const RECENTRAGE = "recentrage-20261106";
async function recentrage() {
  const keep = (process.env.NICHE_MY_HANDLE ?? "galeriedesconneries").replace(/^@/, "").toLowerCase();
  const before = getSettings();
  const removed = Number(db.prepare("DELETE FROM accounts WHERE lower(handle) <> ?").run(keep).changes);
  // Marqué fait tout de suite : un plantage plus loin ne doit pas refaire la suppression.
  saveSettings({ hashtags: [], keywords: [], packLoaded: "", done: [...before.done, RECENTRAGE, NETTOYAGE] });
  log(`recentrage : ${removed} compte(s) supprimé(s) avec leurs vidéos, @${keep} conservé`);
  let info: Parameters<typeof upsertAccount>[0] = { handle: keep };
  try {
    info = await fetchTikTokProfile(keep);
  } catch (e) {
    log(`recentrage : profil @${keep} : ${(e as Error).message}`);
  }
  const acc = upsertAccount(info);
  setFollow(acc.id, getSettings().activeChannel, true);
  for (const name of ["musique-viking", "sexy-femme"]) {
    const r = await loadPack(name, log);
    console.log(`[rehook] pack ${name} : ${r.accounts} compte(s)`);
  }
  scheduleRefresh();
  await runCollection({ discover: true, refresh: false });
  await runWatch();
}

// Nettoyage du 07/11/2026 : les pages hashtag renvoyées vers l'accueil avaient fait entrer le flux
// « Pour toi » (humour) comme vidéos de hashtag. On retire les vidéos hors niche des comptes non suivis.
const NETTOYAGE = "nettoyage-20261107";
function nettoyage() {
  const s = getSettings();
  const tags = new Set(s.hashtags.map((h) => h.toLowerCase()));
  const rows = db
    .prepare("SELECT v.id, v.hashtags FROM videos v JOIN accounts a ON a.id = v.account_id WHERE a.followed = 0 AND v.favorite = 0 AND v.source IN ('hashtag', 'explore', 'keyword')")
    .all() as { id: number; hashtags: string }[];
  let removed = 0;
  for (const r of rows) {
    let hs: string[] = [];
    try {
      hs = JSON.parse(r.hashtags) as string[];
    } catch {
      hs = [];
    }
    if (!hs.some((h) => tags.has(h.toLowerCase()))) {
      db.prepare("DELETE FROM videos WHERE id = ?").run(r.id);
      removed++;
    }
  }
  const orphans = Number(db.prepare("DELETE FROM accounts WHERE followed = 0 AND id NOT IN (SELECT DISTINCT account_id FROM videos)").run().changes);
  saveSettings({ done: [...s.done, NETTOYAGE] });
  log(`nettoyage : ${removed} vidéo(s) hors niche retirée(s), ${orphans} compte(s) sans vidéo retiré(s)`);
}

// Recentrage GTA 6 du 17/11/2026 (demande de Fabrice : « on reconstruit ça ») : ne garder que son
// propre compte, passer la veille sur la sortie de GTA 6. Exécuté une seule fois.
const RECENTRAGE_GTA6 = "recentrage-gta6-20261117";
async function recentrageGta6() {
  const keep = (process.env.NICHE_MY_HANDLE ?? "galeriedesconneries").replace(/^@/, "").toLowerCase();
  const before = getSettings();
  // packLoaded passe tout de suite à « gta6 » : s'il restait vide pendant le chargement, un redémarrage
  // à ce moment-là chargeait le pack par défaut du fichier .env (de l'humour) dans la chaîne GTA 6.
  saveSettings({ hashtags: [], keywords: [], packLoaded: "gta6", done: [...before.done, RECENTRAGE_GTA6] });
  const removed = Number(db.prepare("DELETE FROM accounts WHERE lower(handle) <> ? AND followed = 1").run(keep).changes);
  db.prepare("UPDATE accounts SET channels = ? WHERE followed = 1").run(JSON.stringify([getSettings().activeChannel]));
  log(`recentrage GTA 6 : ${removed} compte(s) suivi(s) retiré(s) avec leurs vidéos, @${keep} conservé`);
  const r = await loadPack("gta6", log, true, "gta-6");
  console.log(`[rehook] pack gta6 : ${r.accounts} compte(s)`);
  scheduleRefresh();
  await runCollection({ discover: true, refresh: false });
  await runWatch();
}

// Rangement du 17/11/2026 : la chaîne GTA 6 ne garde que du GTA. Le compte personnel et les anciennes
// vidéos (humour, etc.) partent dans leur propre chaîne ; le pack GTA 6 (comptes vérifiés) est rechargé.
const RANGEMENT = "rangement-chaines-20261117";
async function rangementChaines() {
  const s = getSettings();
  saveSettings({ done: [...s.done, RANGEMENT] });
  const gta = s.channels.find((c) => c.id === "gta-6");
  if (!gta) return;
  const mine = (process.env.NICHE_MY_HANDLE ?? "galeriedesconneries").replace(/^@/, "").toLowerCase();
  const perso = ensureChannel("Galerie des conneries");
  const acc = db.prepare("SELECT id FROM accounts WHERE lower(handle) = ?").get(mine) as { id: number } | undefined;
  if (acc) {
    setFollow(acc.id, "gta-6", false);
    setFollow(acc.id, perso, true);
    db.prepare("UPDATE videos SET channel_id = ? WHERE account_id = ?").run(perso, acc.id);
  }
  // Anciennes vidéos sans chaîne (relevées avant les chaînes), hors fil Explorer : dans la chaîne perso.
  const moved = Number(db.prepare("UPDATE videos SET channel_id = ? WHERE channel_id IS NULL AND source <> 'explore' AND source <> 'demo'").run(perso).changes);
  // Vidéos du fil Explorer déjà relevées : elles restent partagées (onglet Fil), rien à faire.
  log(`rangement : @${mine} et ${moved} ancienne(s) vidéo(s) dans la chaîne « Galerie des conneries », chaîne GTA 6 nettoyée`);
  setActiveChannel("gta-6");
  const r = await loadPack("gta6", log, false, "gta-6");
  log(`rangement : pack GTA 6 rechargé, ${r.accounts} compte(s) suivi(s)`);
  scheduleRefresh();
  runCollection({ discover: true, refresh: false }).catch(() => {});
}

// Ménage du 17/11/2026 (demande de Fabrice) : la chaîne GTA 6 repart vierge. Tout ce qui a été relevé
// avant (humour, glamour, fil varié) passe dans la chaîne « Galerie des conneries », avec ses anciens réglages.
const MENAGE = "menage-gta6-vierge-20261117";
function menageGta6() {
  const s = getSettings();
  saveSettings({ done: [...s.done, MENAGE] });
  if (!s.channels.some((c) => c.id === "gta-6")) return;
  const perso = ensureChannel("Galerie des conneries");
  // Vidéos : tout sauf celles des comptes suivis par la chaîne GTA 6 (le compte personnel n'en fait pas partie).
  const mine = (process.env.NICHE_MY_HANDLE ?? "galeriedesconneries").replace(/^@/, "").toLowerCase();
  const gtaAccounts = `SELECT id FROM accounts WHERE channels LIKE '%"gta-6"%' AND lower(handle) <> ?`;
  const moved = Number(db.prepare(`UPDATE videos SET channel_id = ? WHERE source <> 'demo' AND account_id NOT IN (${gtaAccounts})`).run(perso, mine).changes);
  db.prepare(`UPDATE videos SET channel_id = 'gta-6' WHERE account_id IN (${gtaAccounts})`).run(mine);
  // La chaîne perso retrouve les hashtags et recherches humour et glamour d'avant.
  const after = getSettings();
  const ch = after.channels.find((c) => c.id === perso);
  if (ch && !ch.hashtags.length) {
    const packs = listPacks().filter((p) => p.name === "humour-fr" || p.name === "sexy-femme");
    ch.hashtags = [...new Set(packs.flatMap((p) => p.hashtags))];
    ch.keywords = [...new Set(packs.flatMap((p) => p.keywords ?? []))];
    saveSettings({ channels: after.channels });
  }
  log(`ménage : ${moved} vidéo(s) rangée(s) dans « Galerie des conneries », chaîne GTA 6 vierge`);
}

// 18/11/2026 : le fil varié avait rempli la chaîne GTA 6 de vidéos sans rapport. On les retire, une fois.
const SANS_FIL = "gta6-sans-fil-20261118";
function gta6SansFil() {
  const s = getSettings();
  saveSettings({ done: [...s.done, SANS_FIL] });
  const n = Number(db.prepare("DELETE FROM videos WHERE channel_id = 'gta-6' AND source = 'explore' AND favorite = 0").run().changes);
  db.prepare("DELETE FROM accounts WHERE followed = 0 AND id NOT IN (SELECT DISTINCT account_id FROM videos)").run();
  log(`chaîne GTA 6 : ${n} vidéo(s) du fil varié retirée(s)`);
}

// Réparation du 02/12/2026 : sur une installation neuve, la chaîne GTA 6 avait reçu le pack Humour
// (pack par défaut de l'ancien .env.example). On la remet d'équerre : comptes et vidéos hors pack retirés.
const REPARATION = "reparation-gta6-20261202";
async function reparationGta6() {
  const s = getSettings();
  saveSettings({ done: [...s.done, REPARATION] });
  const gta = s.channels.find((c) => c.id === "gta-6");
  const pack = listPacks().find((p) => p.name === "gta6");
  if (!gta || !pack) return;
  const wanted = new Set(pack.accounts.map((a) => a.toLowerCase()));
  const polluted = gta.packLoaded !== "gta6" || gta.hashtags.some((h) => ["humour", "drole", "blague", "sketch"].includes(h));
  if (!polluted) return;
  const accounts = db.prepare("SELECT id, handle, channels FROM accounts WHERE channels LIKE '%\"gta-6\"%'").all() as { id: number; handle: string; channels: string }[];
  let removed = 0;
  for (const a of accounts) {
    if (wanted.has(a.handle.toLowerCase())) continue;
    setFollow(a.id, "gta-6", false);
    removed++;
  }
  const vids = Number(db.prepare(`DELETE FROM videos WHERE channel_id = 'gta-6' AND favorite = 0 AND account_id NOT IN (SELECT id FROM accounts WHERE channels LIKE '%"gta-6"%')`).run().changes);
  db.prepare("DELETE FROM accounts WHERE followed = 0 AND id NOT IN (SELECT DISTINCT account_id FROM videos)").run();
  await loadPack("gta6", log, true, "gta-6");
  log(`réparation : chaîne GTA 6 remise sur son pack, ${removed} compte(s) et ${vids} vidéo(s) hors sujet retirés`);
  scheduleRefresh();
}

// 03/12/2026 : les chaînes YouTube du pack GTA 6 sont ajoutées aux installations existantes, puis une découverte part.
const YOUTUBE_GTA6 = "youtube-gta6-20261203";
async function youtubeGta6() {
  const s = getSettings();
  saveSettings({ done: [...s.done, YOUTUBE_GTA6] });
  if (!s.channels.some((c) => c.id === "gta-6")) return;
  const r = await loadPack("gta6", log, false, "gta-6");
  log(`YouTube : pack GTA 6 rechargé (${r.accounts} compte(s), chaînes YouTube comprises)`);
  await runCollection({ discover: true, refresh: false });
}

// 14/12/2026 : cloisonnement des chaînes. Ce qui existait avant (sons, enregistrements, projets) est rangé une fois
// dans la chaîne la plus ancienne ; ensuite chaque nouvel élément prend la chaîne où il est créé.
const CLOISONNEMENT = "cloisonnement-20261214";
function cloisonnement() {
  const s = getSettings();
  if (s.done.includes(CLOISONNEMENT)) return;
  const oldest = [...s.channels].sort((a, b) => a.createdAt - b.createdAt)[0]?.id ?? s.activeChannel;
  try {
    tagLegacy("music", allMusicFiles(), oldest);
    tagLegacy("capture", allCaptures().map((c) => c.id), oldest);
    tagLegacy("project", listProjects(true).map((p) => p.id), oldest);
    // Les idées générées avant le cloisonnement restent à cette chaîne.
    db.prepare("UPDATE settings SET key = ? WHERE key = 'ideas' AND NOT EXISTS (SELECT 1 FROM settings WHERE key = ?)").run(`ideas:${oldest}`, `ideas:${oldest}`);
    log(`cloisonnement : sons, enregistrements et projets existants rangés dans la chaîne « ${s.channels.find((c) => c.id === oldest)?.name ?? oldest} »`);
  } catch (e) {
    console.error("[rehook] cloisonnement :", (e as Error).message);
  }
  saveSettings({ done: [...s.done, CLOISONNEMENT] });
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => {
  console.log(`[rehook] API sur http://localhost:${port}`);
  const count = (db.prepare("SELECT COUNT(*) AS n FROM videos").get() as { n: number }).n;
  const pack = process.env.NICHE_PACK ?? "gta6";
  const settings = getSettings();
  scheduleRefresh();
  scheduleUpdateChecks(busy);
  cloisonnement();
  recoverSounds().catch((e) => console.error("[rehook] reprise des sons :", (e as Error).message));
  try {
    recoverCaptures();
  } catch (e) {
    console.error("[rehook] reprise des enregistrements :", (e as Error).message);
  }
  if (settings.done.includes(RECENTRAGE) && !settings.done.includes(NETTOYAGE)) {
    try {
      nettoyage();
    } catch (e) {
      console.error("[rehook] nettoyage :", (e as Error).message);
    }
  }
  if (settings.done.includes(RECENTRAGE) && !settings.done.includes(YOUTUBE_GTA6)) {
    // après les autres rangements du démarrage
    setTimeout(() => youtubeGta6().catch((e) => console.error("[rehook] YouTube :", (e as Error).message)), 15_000);
  }
  if (!settings.done.includes(CLOISON)) {
    try {
      cloisonnementComptes(log);
    } catch (e) {
      console.error("[rehook] cloisonnement :", (e as Error).message);
    }
  }
  if (!settings.done.includes(REPARATION)) {
    reparationGta6().catch((e) => console.error("[rehook] réparation :", (e as Error).message));
  }
  if (!settings.done.includes(SANS_FIL)) {
    try {
      gta6SansFil();
    } catch (e) {
      console.error("[rehook] sans fil :", (e as Error).message);
    }
  }
  if (settings.done.includes(RECENTRAGE_GTA6) && !settings.done.includes(MENAGE)) {
    try {
      menageGta6();
    } catch (e) {
      console.error("[rehook] ménage :", (e as Error).message);
    }
  }
  if (settings.done.includes(RECENTRAGE_GTA6) && !settings.done.includes(RANGEMENT)) {
    rangementChaines().catch((e) => console.error("[rehook] rangement :", (e as Error).message));
  }
  if (!settings.done.includes(RECENTRAGE)) {
    // Installation neuve : on marque les anciens recentrages comme faits et on passe direct à GTA 6.
    saveSettings({ done: [...settings.done, RECENTRAGE, NETTOYAGE, RECENTRAGE_GTA6, RANGEMENT, MENAGE] });
    recentrageGta6().catch((e) => console.error("[rehook] recentrage GTA 6 :", (e as Error).message));
  } else if (!settings.done.includes(RECENTRAGE_GTA6)) {
    recentrageGta6().catch((e) => console.error("[rehook] recentrage GTA 6 :", (e as Error).message));
  } else if (pack && !settings.packLoaded) {
    console.log(`[rehook] premier lancement : chargement du pack ${pack} (comptes, hashtags, vidéos)…`);
    (async () => {
      for (const name of pack.split(",").map((x) => x.trim()).filter(Boolean)) {
        const r = await loadPack(name, log);
        console.log(`[rehook] pack ${name} : ${r.accounts} compte(s), ${r.videos} vidéo(s)`);
      }
      await runCollection({ discover: true, refresh: false });
      await runWatch();
    })().catch((e) => console.error("[rehook] pack :", (e as Error).message));
  } else if (count === 0 && process.env.NICHE_NO_DEMO !== "1") {
    console.log(`[rehook] base vide : ${seedDemo()} vidéos de démonstration ajoutées`);
  }
});
