// Analyse de la vidéo source : téléchargement, images clés, transcription
// (sous-titres automatiques TikTok, sinon Whisper si OPENAI_API_KEY), texte incrusté.
// Le résultat est gardé dans data/analysis/<id vidéo>/ pour les relances.
import { downloadGenericVideo } from "../providers/ytdlp.js";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "../paths.js";
import { ffmpeg, mediaDuration } from "../media.js";
import { fetchTikTokAsset, fetchTikTokVideoDetail } from "../providers/tiktok-page.js";
import { db, getSettings, type VideoRow } from "../db.js";

export type SourceAnalysis = {
  frames: string[]; // chemins absolus des images clés
  frameTimes: number[];
  transcript: string | null;
  transcriptSource: "tiktok" | "whisper" | null;
  stickers: string[];
  durationS: number | null;
  videoFile: string | null;
};

/** Vidéos d'origine téléchargées et leurs analyses. REHOOK_SOURCES_DIR dans .env pour les mettre sur un autre disque
 * (ex. D:\\REHOOK-sources) : une vidéo d'une heure pèse plusieurs Go. Les vidéos déjà là dans data\\analysis restent lues. */
const LEGACY_ANALYSIS_DIR = path.join(DATA_DIR, "analysis");
export const ANALYSIS_DIR = process.env.REHOOK_SOURCES_DIR || LEGACY_ANALYSIS_DIR;
try {
  fs.mkdirSync(ANALYSIS_DIR, { recursive: true });
} catch {
  /* disque absent : erreur claire au premier téléchargement */
}
const MAX_BYTES = 150 * 1024 * 1024;

function parseVtt(vtt: string): string {
  const lines = vtt.split(/\r?\n/);
  const out: string[] = [];
  let stamp = "";
  for (const line of lines) {
    const m = line.match(/^(\d\d):(\d\d):(\d\d)[.,]\d+\s+-->/);
    if (m) {
      const s = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
      stamp = `[${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}]`;
      continue;
    }
    if (!line.trim() || line === "WEBVTT" || /^\d+$/.test(line) || line.startsWith("NOTE")) continue;
    out.push(stamp ? `${stamp} ${line.trim()}` : line.trim());
    stamp = "";
  }
  return out.join("\n");
}

async function whisper(audioFile: string, language: string | undefined, log: (l: string) => void): Promise<string | null> {
  if (!process.env.OPENAI_API_KEY) return null;
  try {
    const form = new FormData();
    form.append("file", new Blob([fs.readFileSync(audioFile)]), "audio.mp3");
    form.append("model", process.env.OPENAI_TRANSCRIBE_MODEL || "whisper-1");
    form.append("response_format", "verbose_json");
    if (language && language !== "auto") form.append("language", language);
    const r = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: form,
    });
    if (!r.ok) throw new Error(`OpenAI a répondu ${r.status}`);
    const j = (await r.json()) as { text?: string; segments?: { start: number; text: string }[] };
    if (j.segments?.length) {
      return j.segments.map((s) => `[${Math.floor(s.start / 60)}:${String(Math.floor(s.start % 60)).padStart(2, "0")}] ${s.text.trim()}`).join("\n");
    }
    return j.text ?? null;
  } catch (e) {
    log(`transcription : ${(e as Error).message}`);
    return null;
  }
}

// ---------- Rangement par chaîne puis par genre (Fabrice, 18/12/2026 et 20/12/2026) ----------
// Un dossier par chaîne de Rehook (GTA 6, Galerie des conneries, Alliance Group, Miftah…), puis un dossier par genre :
//   F:\REHOOK-sources\Miftah\Nasheeds\Emotional Background Nasheed [1348].mp4
//   F:\REHOOK-sources\Galerie des conneries\Autres\La Reine des Neiges [1369].mp4
// Genres : Nasheeds, Documentaires, Voix masculines, Voix féminines, Autres (devinés d'après le titre).
// Pour changer le genre d'une vidéo : la glisser dans un autre dossier de genre, Rehook la retrouve par son [numéro].
// Une vidéo qui change de chaîne (réimportée depuis une autre chaîne) part toute seule dans le dossier de sa nouvelle chaîne.
// Le travail de Rehook (images clés, analyse) va dans le dossier caché « .analyse ».
const clean = (t: string, max = 70) =>
  (t || "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/#\S+/g, "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .replace(/[. ]+$/, "");
export const GENRES = ["Nasheeds", "Documentaires", "Voix masculines", "Voix féminines", "Autres"] as const;
export function videoGenre(v: VideoRow): (typeof GENRES)[number] {
  const t = `${v.caption ?? ""} ${v.hashtags ?? ""}`.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/nash[ie]{1,2}d|nachid|anachid|anash|nasheed|نشيد|اناشيد|أناشيد|humming/.test(t)) return "Nasheeds";
  if (/voix (feminine|de femme|femme)|female voice|woman voice|narratrice/.test(t)) return "Voix féminines";
  if (/voix (masculine|d.homme|homme)|male voice|man voice|narrateur/.test(t)) return "Voix masculines";
  if (/documentaire|documentary|docu\b|reportage/.test(t)) return "Documentaires";
  return "Autres";
}
/** Nom du dossier de la chaîne de la vidéo (nom affiché dans Rehook). */
export function chaineName(v: VideoRow): string {
  const ch = getSettings().channels.find((c) => c.id === v.channel_id);
  return clean(ch?.name ?? "", 50) || "Sans chaîne";
}
/** Un dossier par chaîne existe toujours, même vide, pour savoir où ranger. */
export function ensureChaineDirs(): void {
  try {
    for (const c of getSettings().channels) {
      const n = clean(c.name, 50);
      if (n) fs.mkdirSync(path.join(ANALYSIS_DIR, n), { recursive: true });
    }
  } catch {
    // disque absent : on réessaiera
  }
}
const isGenre = (n: string) => (GENRES as readonly string[]).includes(n);
export function videoTitle(v: VideoRow): string {
  return clean(v.caption, 70) || clean(v.external_id, 40) || `video ${v.id}`;
}
const WORK_DIR = path.join(ANALYSIS_DIR, ".analyse");
let fileIndex: Map<number, string> | null = null;
function indexFiles(): Map<number, string> {
  if (fileIndex) return fileIndex;
  fileIndex = new Map();
  // « <chaîne>\<genre>\titre [n°].mp4 », et l'ancien « <genre>\titre [n°].mp4 »
  const walk = (d: string, depth: number) => {
    let ents: fs.Dirent[] = [];
    try {
      ents = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (e.name.startsWith(".")) continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) {
        if (depth < 2) walk(full, depth + 1);
        continue;
      }
      const m = /\[(\d+)\]\.mp4$/i.exec(e.name);
      if (m && depth >= 1) fileIndex!.set(Number(m[1]), full);
    }
  };
  if (fs.existsSync(ANALYSIS_DIR)) walk(ANALYSIS_DIR, 0);
  return fileIndex;
}
/** Dossier de travail de la vidéo (images clés, analyse), caché. */
export function videoDir(v: VideoRow): string {
  if (!fs.existsSync(WORK_DIR)) {
    fs.mkdirSync(WORK_DIR, { recursive: true });
    if (process.platform === "win32") spawnHide(WORK_DIR);
  }
  return path.join(WORK_DIR, String(v.id));
}
function spawnHide(p: string) {
  try {
    void import("node:child_process").then((cp) => cp.execFile("attrib", ["+h", p], { windowsHide: true }, () => {}));
  } catch {
    // pas grave : le dossier reste visible
  }
}
/** Fichier vidéo : « <chaîne>\<genre>\<titre> [n°].mp4 ». Si la vidéo a été glissée dans un autre genre, on la retrouve là ;
 * si elle a changé de chaîne (ou vient de l'ancien rangement sans chaîne), elle part dans le dossier de sa chaîne. */
export function videoFileIn(_dir: string, v: VideoRow): string {
  const chaine = path.join(ANALYSIS_DIR, chaineName(v));
  const known = indexFiles().get(v.id);
  if (known && fs.existsSync(known)) {
    if (known.startsWith(chaine + path.sep)) return known;
    const g = path.basename(path.dirname(known));
    const to = path.join(chaine, isGenre(g) ? g : videoGenre(v), path.basename(known));
    try {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      if (!fs.existsSync(to)) fs.renameSync(known, to);
      indexFiles().set(v.id, to);
      return to;
    } catch {
      return known; // fichier ouvert : rangé au prochain démarrage
    }
  }
  const f = path.join(chaine, videoGenre(v), `${videoTitle(v)} [${v.id}].mp4`);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  indexFiles().set(v.id, f);
  return f;
}
/** Range un ancien emplacement (« 1349\source.mp4 », « YouTube\compte\titre [1349]\… ») au nouveau. */
function rangerUn(v: VideoRow, oldDir: string): boolean {
  let moved = false;
  for (const f of fs.readdirSync(oldDir)) {
    const from = path.join(oldDir, f);
    if (/\.mp4$/i.test(f) && !/^frame/i.test(f) && fs.statSync(from).isFile()) {
      const to = videoFileIn("", v);
      if (!fs.existsSync(to)) fs.renameSync(from, to);
      moved = true;
    } else {
      const wd = videoDir(v);
      fs.mkdirSync(wd, { recursive: true });
      if (!fs.existsSync(path.join(wd, f))) fs.renameSync(from, path.join(wd, f));
    }
  }
  try {
    fs.rmdirSync(oldDir);
  } catch {
    // pas vide
  }
  return moved;
}
const rmEmpty = (d: string) => {
  try {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) rmEmpty(path.join(d, e.name));
    if (d !== ANALYSIS_DIR && !fs.readdirSync(d).length) fs.rmdirSync(d);
  } catch {
    // ignoré
  }
};
/** Le dossier fait foi : une vidéo que Fabrice a glissée à la main dans le dossier d'une autre chaîne passe dans cette chaîne
 * (Fabrice, 20/12/2026 : la Reine des Neiges glissée de Miftah vers « Galerie des conneries »). */
export function chainesDepuisDossiers(): number {
  const byName = new Map(getSettings().channels.map((c) => [clean(c.name, 50), c.id] as const));
  let n = 0;
  fileIndex = null;
  for (const [id, file] of indexFiles()) {
    const rel = path.relative(ANALYSIS_DIR, file).split(path.sep);
    if (rel.length !== 3) continue; // « chaîne\genre\fichier » seulement
    const ch = byName.get(rel[0]);
    if (!ch) continue;
    n += Number(db.prepare("UPDATE videos SET channel_id = ? WHERE id = ? AND (channel_id IS NULL OR channel_id <> ?)").run(ch, id, ch).changes);
  }
  return n;
}
/** Après un changement de chaîne (réimport) : si le fichier existe déjà, il part tout de suite dans le dossier de sa chaîne. */
export function suivreChaine(videoId: number): void {
  try {
    if (!indexFiles().has(videoId)) return;
    const v = db.prepare("SELECT * FROM videos WHERE id = ?").get(videoId) as VideoRow | undefined;
    if (v) videoFileIn("", v);
  } catch {
    // fichier ouvert : rangé au prochain démarrage
  }
}
/** Au démarrage : tout ancien rangement est remis par chaîne puis par genre, et les dossiers vides sont retirés. */
export function rangerAnciensDossiers(): number {
  if (!fs.existsSync(ANALYSIS_DIR)) return 0;
  ensureChaineDirs();
  try {
    chainesDepuisDossiers();
  } catch {
    // base occupée : au prochain démarrage
  }
  const get = (id: number) => db.prepare("SELECT * FROM videos WHERE id = ?").get(id) as VideoRow | undefined;
  let n = 0;
  const walk = (d: string, depth: number) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.startsWith(".")) continue;
      const full = path.join(d, e.name);
      const m = depth === 0 ? /^(\d+)$/.exec(e.name) : /\[(\d+)\]$/.exec(e.name);
      const v = m ? get(Number(m[1])) : undefined;
      if (v) {
        try {
          if (rangerUn(v, full)) n++;
        } catch {
          // fichier ouvert : au prochain démarrage
        }
      } else if (depth < 2 && !isGenre(e.name) && !chaines.has(e.name)) walk(full, depth + 1);
    }
  };
  const chaines = new Set(getSettings().channels.map((c) => clean(c.name, 50)).filter(Boolean));
  walk(ANALYSIS_DIR, 0);
  // Ancien rangement par genre à la racine : chaque vidéo part dans le dossier de sa chaîne.
  for (const g of GENRES) {
    const d = path.join(ANALYSIS_DIR, g);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) {
      const m = /\[(\d+)\]\.mp4$/i.exec(f);
      const v = m ? get(Number(m[1])) : undefined;
      if (!v) continue;
      try {
        if (videoFileIn("", v) !== path.join(d, f)) n++;
      } catch {
        // fichier ouvert : au prochain démarrage
      }
    }
  }
  for (const g of fs.readdirSync(ANALYSIS_DIR)) if (!g.startsWith(".") && !chaines.has(g)) rmEmpty(path.join(ANALYSIS_DIR, g));
  return n;
}

/** Fichier mp4 de la vidéo source, téléchargé une fois dans data/analysis/<id>/ (lecteur intégré et analyse). */
/** Dernière raison d'échec par vidéo, pour la dire à l'écran. */
export const lastSourceError = new Map<number, string>();

/** Téléchargements en cours : une seule fois par vidéo, avec l'avancement (aperçu, miniatures et onde demandaient chacun le leur). */
const sourceJobs = new Map<number, Promise<string | null>>();
export const sourcePct = new Map<number, number>();
export function sourceState(video: VideoRow): { ready: boolean; downloading: boolean; pct: number | null; error: string | null } {
  const ok = (f: string) => fs.existsSync(f) && fs.statSync(f).size > 0;
  const ready = ok(videoFileIn(videoDir(video), video)) || ok(path.join(LEGACY_ANALYSIS_DIR, String(video.id), "source.mp4"));
  return { ready, downloading: sourceJobs.has(video.id), pct: sourcePct.get(video.id) ?? null, error: ready || sourceJobs.has(video.id) ? null : (lastSourceError.get(video.id) ?? null) };
}
export function ensureSourceFile(video: VideoRow, log: (l: string) => void = () => {}): Promise<string | null> {
  const mp4 = videoFileIn(videoDir(video), video);
  if (fs.existsSync(mp4) && fs.statSync(mp4).size > 0) return Promise.resolve(mp4);
  const old = path.join(LEGACY_ANALYSIS_DIR, String(video.id), "source.mp4");
  if (old !== mp4 && fs.existsSync(old) && fs.statSync(old).size > 0) return Promise.resolve(old);
  const cur = sourceJobs.get(video.id);
  if (cur) return cur;
  lastSourceError.delete(video.id);
  const job = ensureSourceFileOnce(video, log).finally(() => {
    sourceJobs.delete(video.id);
    sourcePct.delete(video.id);
  });
  sourceJobs.set(video.id, job);
  return job;
}
async function ensureSourceFileOnce(video: VideoRow, log: (l: string) => void): Promise<string | null> {
  const dir = videoDir(video);
  const mp4 = videoFileIn(dir, video);
  if (fs.existsSync(mp4) && fs.statSync(mp4).size > 0) return mp4;
  if (video.source === "demo") return null;
  fs.mkdirSync(dir, { recursive: true });
  if (!/tiktok\.com/.test(video.url)) {
    // YouTube, Instagram, etc. : téléchargement par yt-dlp.
    try {
      await downloadGenericVideo(video.url, mp4, (p) => sourcePct.set(video.id, p));
      return mp4;
    } catch (e) {
      lastSourceError.set(video.id, (e as Error).message);
      log(`vidéo source : ${(e as Error).message}`);
      return null;
    }
  }
  try {
    const detail = await fetchTikTokVideoDetail(video.url, video.source);
    if (!detail.playAddr) return null;
    const r = await fetchTikTokAsset(detail.playAddr, detail.cookies);
    if (!r.ok) throw new Error(`TikTok a répondu ${r.status}`);
    const len = Number(r.headers.get("content-length") ?? 0);
    if (len > MAX_BYTES) throw new Error("fichier trop gros");
    const tmp = mp4 + ".part";
    fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
    fs.renameSync(tmp, mp4);
    return mp4;
  } catch (e) {
    log(`vidéo source : ${(e as Error).message}`);
    return null;
  }
}

export async function analyzeSource(video: VideoRow, log: (l: string) => void, onProgress?: (p: number) => void): Promise<SourceAnalysis> {
  const dir = videoDir(video);
  const cacheFile = path.join(dir, "analysis.json");
  if (fs.existsSync(cacheFile)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8")) as SourceAnalysis;
      if (cached.frames.every((f) => fs.existsSync(f))) {
        log("analyse : résultat déjà en cache");
        return cached;
      }
    } catch {
      // cache illisible : on refait
    }
  }
  fs.mkdirSync(dir, { recursive: true });
  const result: SourceAnalysis = { frames: [], frameTimes: [], transcript: null, transcriptSource: null, stickers: [], durationS: video.duration_s, videoFile: null };

  if (video.source === "demo" || !/tiktok\.com/.test(video.url)) {
    log("analyse : pas de vidéo source téléchargeable");
    return result;
  }

  let detail: Awaited<ReturnType<typeof fetchTikTokVideoDetail>>;
  try {
    detail = await fetchTikTokVideoDetail(video.url, video.source);
  } catch (e) {
    log(`analyse : page TikTok : ${(e as Error).message}`);
    return result;
  }
  result.stickers = detail.stickers;
  onProgress?.(0.2);

  // Sous-titres automatiques TikTok : la transcription gratuite.
  const sub = detail.subtitles.find((s) => s.format === "webvtt") ?? detail.subtitles[0];
  if (sub) {
    try {
      const r = await fetchTikTokAsset(sub.url, detail.cookies);
      if (r.ok) {
        const text = parseVtt(await r.text());
        if (text.trim()) {
          result.transcript = text;
          result.transcriptSource = "tiktok";
          log(`analyse : sous-titres TikTok (${sub.lang}, ${text.split("\n").length} lignes)`);
        }
      }
    } catch (e) {
      log(`analyse : sous-titres : ${(e as Error).message}`);
    }
  }
  onProgress?.(0.35);

  // Vidéo : images clés (et audio pour Whisper si pas de sous-titres).
  if (detail.playAddr) {
    const mp4 = videoFileIn(dir, video);
    try {
      const r = await fetchTikTokAsset(detail.playAddr, detail.cookies);
      if (!r.ok) throw new Error(`TikTok a répondu ${r.status}`);
      const len = Number(r.headers.get("content-length") ?? 0);
      if (len > MAX_BYTES) throw new Error("fichier trop gros");
      fs.writeFileSync(mp4, Buffer.from(await r.arrayBuffer()));
      result.videoFile = mp4;
      const duration = (await mediaDuration(mp4)) ?? video.duration_s ?? 30;
      result.durationS = duration;
      const n = Math.min(10, Math.max(4, Math.round(duration / 6)));
      for (let i = 0; i < n; i++) {
        const t = ((i + 0.5) / n) * duration;
        const out = path.join(dir, `frame-${i}.jpg`);
        await ffmpeg(["-ss", t.toFixed(2), "-i", mp4, "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", "4", out]);
        if (fs.existsSync(out)) {
          result.frames.push(out);
          result.frameTimes.push(Math.round(t));
        }
        onProgress?.(0.35 + 0.4 * ((i + 1) / n));
      }
      log(`analyse : ${result.frames.length} images clés sur ${Math.round(duration)} s`);
      if (!result.transcript && process.env.OPENAI_API_KEY) {
        const audio = path.join(dir, "audio.mp3");
        await ffmpeg(["-i", mp4, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", audio]);
        const text = await whisper(audio, undefined, log);
        if (text) {
          result.transcript = text;
          result.transcriptSource = "whisper";
          log("analyse : transcription Whisper");
        }
      }
    } catch (e) {
      log(`analyse : vidéo : ${(e as Error).message}`);
    }
  }
  if (!result.transcript) log("analyse : pas de transcription (pas de sous-titres TikTok" + (process.env.OPENAI_API_KEY ? ")" : ", ni OPENAI_API_KEY pour Whisper)"));
  fs.writeFileSync(cacheFile, JSON.stringify(result, null, 2));
  onProgress?.(1);
  return result;
}
