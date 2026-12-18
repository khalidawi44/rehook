// Analyse de la vidéo source : téléchargement, images clés, transcription
// (sous-titres automatiques TikTok, sinon Whisper si OPENAI_API_KEY), texte incrusté.
// Le résultat est gardé dans data/analysis/<id vidéo>/ pour les relances.
import { downloadGenericVideo } from "../providers/ytdlp.js";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "../paths.js";
import { ffmpeg, mediaDuration } from "../media.js";
import { fetchTikTokAsset, fetchTikTokVideoDetail } from "../providers/tiktok-page.js";
import { db, type VideoRow } from "../db.js";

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

// ---------- Rangement lisible (Fabrice, 18/12/2026) ----------
// Avant : F:\REHOOK-sources\1349\source.mp4. Maintenant :
// F:\REHOOK-sources\YouTube\fkj1\Terre Sous Influence [1349]\Terre Sous Influence.mp4
// Le numéro entre crochets reste la clé : on retrouve toujours le dossier, même si le titre change.
const clean = (t: string, max = 70) =>
  (t || "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/#\S+/g, "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .replace(/[. ]+$/, "");
const PLATFORMS: Record<string, string> = { tiktok: "TikTok", youtube: "YouTube", instagram: "Instagram", facebook: "Facebook", twitter: "X", x: "X", vimeo: "Vimeo", dailymotion: "Dailymotion" };
function platformLabel(v: VideoRow): string {
  const p = (v.platform || "").toLowerCase();
  if (PLATFORMS[p]) return PLATFORMS[p];
  const host = /^https?:\/\/(?:www\.|m\.)?([^/.]+)/i.exec(v.url ?? "")?.[1]?.toLowerCase() ?? "";
  if (host === "youtu") return "YouTube";
  return PLATFORMS[host] ?? (clean(host, 30) || "Autres");
}
export function videoTitle(v: VideoRow): string {
  return clean(v.caption, 60) || clean(v.external_id, 40) || `video ${v.id}`;
}
let dirIndex: Map<number, string> | null = null;
function indexDirs(): Map<number, string> {
  if (dirIndex) return dirIndex;
  dirIndex = new Map();
  const walk = (d: string, depth: number) => {
    let ents: fs.Dirent[] = [];
    try {
      ents = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (!e.isDirectory()) continue;
      const m = /\[(\d+)\]$/.exec(e.name);
      if (m) dirIndex!.set(Number(m[1]), path.join(d, e.name));
      else if (depth < 2) walk(path.join(d, e.name), depth + 1);
    }
  };
  walk(ANALYSIS_DIR, 0);
  return dirIndex;
}
/** Dossier de la vidéo : retrouvé par son numéro, sinon créé à un nom lisible ; un ancien dossier « 1349 » y est déplacé. */
export function videoDir(v: VideoRow): string {
  const idx = indexDirs();
  const known = idx.get(v.id);
  if (known && fs.existsSync(known)) return known;
  const acc = db.prepare("SELECT handle FROM accounts WHERE id = ?").get(v.account_id) as { handle: string } | undefined;
  const dir = path.join(ANALYSIS_DIR, platformLabel(v), clean(acc?.handle ?? "", 40) || "sans compte", `${videoTitle(v)} [${v.id}]`);
  const old = path.join(ANALYSIS_DIR, String(v.id));
  try {
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    if (fs.existsSync(old) && !fs.existsSync(dir)) {
      fs.renameSync(old, dir);
      const src = path.join(dir, "source.mp4");
      if (fs.existsSync(src)) fs.renameSync(src, path.join(dir, `${videoTitle(v)}.mp4`));
    }
  } catch {
    // fichier ouvert (lecture en cours) : on garde l'ancien dossier pour cette fois
    if (fs.existsSync(old)) return old;
  }
  idx.set(v.id, dir);
  return dir;
}
/** Au démarrage : les anciens dossiers numérotés (« 1349 ») sont rangés tout de suite à leur nom lisible. */
export function rangerAnciensDossiers(): number {
  let n = 0;
  let names: string[] = [];
  try {
    names = fs.readdirSync(ANALYSIS_DIR).filter((f) => /^\d+$/.test(f));
  } catch {
    return 0;
  }
  for (const f of names) {
    const v = db.prepare("SELECT * FROM videos WHERE id = ?").get(Number(f)) as VideoRow | undefined;
    if (v && videoDir(v) !== path.join(ANALYSIS_DIR, f)) n++;
  }
  return n;
}
/** Vidéo de ce dossier : « <titre>.mp4 », ou l'ancien « source.mp4 ». */
export function videoFileIn(dir: string, v: VideoRow): string {
  const named = path.join(dir, `${videoTitle(v)}.mp4`);
  if (fs.existsSync(named)) return named;
  const old = path.join(dir, "source.mp4");
  if (fs.existsSync(old)) return old;
  try {
    const any = fs.readdirSync(dir).find((f) => /\.mp4$/i.test(f) && !/^frame/i.test(f));
    if (any) return path.join(dir, any);
  } catch {
    // dossier pas encore créé
  }
  return named;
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
