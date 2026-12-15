// Enregistrements d'écran : WebM reçu du navigateur, converti en MP4 (H.264)
// dans data/public/captures/, réutilisable comme fond d'une recréation.
import { inActiveChannel, tagItem } from "./scope.js";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { spawn } from "node:child_process";
import { FFMPEG, FFPROBE, mediaDuration } from "./media.js";
import { PUBLIC_DIR } from "./paths.js";

const execFileP = promisify(execFile);
export const CAPTURES_DIR = path.join(PUBLIC_DIR, "captures");
fs.mkdirSync(CAPTURES_DIR, { recursive: true });

// state : "recording" (le navigateur envoie encore), "converting" (MP4 en préparation, le WebM est déjà là),
// "webm" (conversion impossible, le WebM reste utilisable). Absent : MP4 prêt.
export type Capture = { id: string; name: string; file: string; url: string; durationS: number; width: number; height: number; createdAt: number; state?: "recording" | "converting" | "webm"; progress?: number };

const metaFile = path.join(CAPTURES_DIR, "captures.json");

function readMeta(): Capture[] {
  try {
    return JSON.parse(fs.readFileSync(metaFile, "utf8")) as Capture[];
  } catch {
    return [];
  }
}

function writeMeta(list: Capture[]) {
  fs.writeFileSync(metaFile, JSON.stringify(list, null, 2));
}

/** Tous les enregistrements, toutes chaînes confondues (usage interne). */
export const allCaptures = (): Capture[] => readMeta().filter((c) => fs.existsSync(path.join(CAPTURES_DIR, c.file)));

export function listCaptures(): Capture[] {
  return inActiveChannel("capture", allCaptures(), (c) => c.id)
    .map((c) => (c.state === "converting" ? { ...c, progress: liveProgress.get(c.id) ?? 0 } : c));
}

async function dimensions(file: string): Promise<{ width: number; height: number }> {
  try {
    const { stdout } = await execFileP(FFPROBE, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file]);
    const [w, h] = stdout.trim().split(",").map(Number);
    return { width: w || 0, height: h || 0 };
  } catch {
    return { width: 0, height: 0 };
  }
}

export type ConvertJob = { id: string; status: "running" | "done" | "error"; progress: number; capture: Capture | null; error: string | null; name?: string; startedAt?: number; endedAt?: number; copied?: boolean };
const convertJobs = new Map<string, ConvertJob>();
export const listConvertJobs = () => [...convertJobs.values()];
export const getConvertJob = (id: string) => convertJobs.get(id) ?? null;

/** Conversion en arrière-plan avec progression (durée connue côté navigateur). */
/** Codecs de la première piste vidéo et audio. */
async function streamCodecs(file: string): Promise<{ v: string; pix: string; a: string }> {
  try {
    const { stdout } = await execFileP(FFPROBE, ["-v", "error", "-show_entries", "stream=codec_type,codec_name,pix_fmt", "-of", "json", file]);
    const st = (JSON.parse(stdout).streams ?? []) as { codec_type: string; codec_name: string; pix_fmt?: string }[];
    const v = st.find((x) => x.codec_type === "video");
    const a = st.find((x) => x.codec_type === "audio");
    return { v: v?.codec_name ?? "", pix: v?.pix_fmt ?? "", a: a?.codec_name ?? "" };
  } catch {
    return { v: "", pix: "", a: "" };
  }
}

export function startCaptureConversion(webm: Buffer, name: string, durationHintS: number): ConvertJob {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const job: ConvertJob = { id, status: "running", progress: 0, capture: null, error: null, name: name.trim() || "vidéo importée", startedAt: Date.now() };
  convertJobs.set(id, job);
  (async () => {
    const src = path.join(CAPTURES_DIR, `${id}.webm`);
    const out = path.join(CAPTURES_DIR, `${id}.mp4`);
    fs.writeFileSync(src, webm);
    try {
      const total = Math.max(1, durationHintS || (await mediaDuration(src)) || 1);
      // Vidéo déjà en H.264 (cas des MP4 et MOV du téléphone ou du PC) : recopiée telle quelle, en quelques
      // secondes même pour 20 minutes. Sinon (WebM de l'enregistreur…) : réencodage.
      const codecs = await streamCodecs(src);
      const canCopy = codecs.v === "h264" && (codecs.pix === "yuv420p" || codecs.pix === "yuvj420p");
      job.copied = canCopy;
      const args = canCopy
        ? ["-i", src, "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "copy", ...(codecs.a === "aac" ? ["-c:a", "copy"] : ["-c:a", "aac", "-b:a", "160k"]), "-movflags", "+faststart", out]
        : ["-i", src, "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", out];
      await new Promise<void>((resolve, reject) => {
        const p = spawn(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-nostats", "-progress", "pipe:1", ...args]);
        let err = "";
        p.stdout.on("data", (d: Buffer) => {
          const m = String(d).match(/out_time_us=(\d+)/g);
          if (m) job.progress = Math.min(0.99, Number(m[m.length - 1].split("=")[1]) / 1e6 / total);
        });
        p.stderr.on("data", (d: Buffer) => (err += d));
        p.on("error", reject);
        p.on("close", (code) => (code === 0 ? resolve() : reject(new Error("ffmpeg : " + err.slice(-300)))));
      });
      const durationS = (await mediaDuration(out)) ?? 0;
      const dim = await dimensions(out);
      const capture: Capture = { id, name: name.trim() || id, file: `${id}.mp4`, url: `/public/captures/${id}.mp4`, durationS, ...dim, createdAt: Math.floor(Date.now() / 1000) };
      writeMeta([capture, ...readMeta()]);
      tagItem("capture", id);
      job.capture = capture;
      job.progress = 1;
      job.status = "done";
      job.endedAt = Date.now();
    } catch (e) {
      job.status = "error";
      job.error = (e as Error).message;
      job.endedAt = Date.now();
    } finally {
      fs.rmSync(src, { force: true });
    }
  })();
  return job;
}

export async function saveCapture(webm: Buffer, name: string): Promise<Capture> {
  const job = startCaptureConversion(webm, name, 0);
  while (job.status === "running") await new Promise((r) => setTimeout(r, 300));
  if (job.status === "error" || !job.capture) throw new Error(job.error ?? "Conversion échouée");
  return job.capture;
}

export function deleteCapture(id: string): boolean {
  const list = readMeta();
  const c = list.find((x) => x.id === id);
  if (!c) return false;
  fs.rmSync(path.join(CAPTURES_DIR, c.file), { force: true });
  fs.rmSync(path.join(CAPTURES_DIR, `${c.id}.webm`), { force: true });
  writeMeta(list.filter((x) => x.id !== id));
  return true;
}

export function capturePath(id: string): { rel: string; durationS: number } | null {
  const c = readMeta().find((x) => x.id === id);
  if (!c || !fs.existsSync(path.join(CAPTURES_DIR, c.file))) return null;
  return { rel: `captures/${c.file}`, durationS: c.durationS };
}

// ---- Enregistrement écrit sur le disque au fil de l'eau : rien ne dépend d'un bouton « Garder » ----

const liveProgress = new Map<string, number>();
const converting = new Set<string>();
/** Occupé : un MP4 se prépare, ou un enregistrement reçoit encore des morceaux (dernier il y a moins de 30 s). */
export const capturesBusy = () =>
  converting.size > 0 ||
  readMeta().some((c) => {
    if (c.state !== "recording") return false;
    try {
      return Date.now() - fs.statSync(path.join(CAPTURES_DIR, `${c.id}.webm`)).mtimeMs < 30_000;
    } catch {
      return false;
    }
  });
const SAFE_ID = /^[a-z0-9]{6,24}$/;
const update = (id: string, patch: Partial<Capture>) => writeMeta(readMeta().map((c) => (c.id === id ? { ...c, ...patch } : c)));

/** Début d'un enregistrement : le fichier existe tout de suite, les morceaux s'y ajoutent. */
export function beginCapture(name: string): Capture {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  fs.writeFileSync(path.join(CAPTURES_DIR, `${id}.webm`), "");
  const capture: Capture = { id, name: name.trim() || `capture-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`, file: `${id}.webm`, url: `/public/captures/${id}.webm`, durationS: 0, width: 0, height: 0, createdAt: Math.floor(Date.now() / 1000), state: "recording" };
  writeMeta([capture, ...readMeta()]);
  tagItem("capture", id);
  return capture;
}

export function appendCapture(id: string, chunk: Buffer): boolean {
  if (!SAFE_ID.test(id)) return false;
  const c = readMeta().find((x) => x.id === id);
  if (!c || c.state !== "recording") return false;
  fs.appendFileSync(path.join(CAPTURES_DIR, `${id}.webm`), chunk);
  return true;
}

function ffmpegRun(args: string[], total: number, id: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const p = spawn(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-nostats", "-progress", "pipe:1", ...args]);
    let err = "";
    p.stdout.on("data", (d: Buffer) => {
      const m = String(d).match(/out_time_us=(\d+)/g);
      if (m) liveProgress.set(id, Math.min(0.99, Number(m[m.length - 1].split("=")[1]) / 1e6 / total));
    });
    p.stderr.on("data", (d: Buffer) => (err += d));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error("ffmpeg : " + err.slice(-300)))));
  });
}

async function videoCodec(file: string): Promise<string> {
  try {
    const { stdout } = await execFileP(FFPROBE, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name", "-of", "csv=p=0", file]);
    return stdout.trim();
  } catch {
    return "";
  }
}

/** WebM vers MP4 en arrière-plan. Si l'image est déjà en H.264, simple recopie (quelques secondes), sinon réencodage rapide. */
async function convertInBackground(id: string, hintS: number) {
  if (converting.has(id)) return;
  converting.add(id);
  const src = path.join(CAPTURES_DIR, `${id}.webm`);
  const out = path.join(CAPTURES_DIR, `${id}.mp4`);
  const tmp = path.join(CAPTURES_DIR, `${id}.tmp.mp4`);
  try {
    const total = Math.max(1, hintS || (await mediaDuration(src)) || 1);
    const audio = ["-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", tmp];
    let ok = false;
    if ((await videoCodec(src)) === "h264") {
      try {
        await ffmpegRun(["-i", src, "-c:v", "copy", ...audio], total, id);
        const d = (await mediaDuration(tmp)) ?? 0;
        ok = d > 0 && (!hintS || Math.abs(d - hintS) < Math.max(3, hintS * 0.2));
      } catch {
        ok = false;
      }
    }
    if (!ok) await ffmpegRun(["-i", src, "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "19", "-pix_fmt", "yuv420p", ...audio], total, id);
    fs.renameSync(tmp, out);
    const durationS = (await mediaDuration(out)) ?? hintS;
    const dim = await dimensions(out);
    update(id, { file: `${id}.mp4`, url: `/public/captures/${id}.mp4`, durationS, ...dim, state: undefined });
    fs.rmSync(src, { force: true });
  } catch (e) {
    // Le WebM reste : l'enregistrement n'est jamais perdu, il sera retenté au prochain démarrage sur demande.
    console.warn("[rehook] conversion de l'enregistrement :", (e as Error).message);
    fs.rmSync(tmp, { force: true });
    update(id, { state: "webm" });
  } finally {
    converting.delete(id);
    liveProgress.delete(id);
  }
}

/** Fin d'un enregistrement : il est dans la liste tout de suite (WebM), le MP4 suit tout seul. */
export async function finishCapture(id: string, durationS: number, name: string): Promise<Capture | null> {
  const c = readMeta().find((x) => x.id === id);
  if (!c || c.state !== "recording") return c ?? null;
  const file = path.join(CAPTURES_DIR, `${id}.webm`);
  if (!fs.existsSync(file) || fs.statSync(file).size === 0) {
    deleteCapture(id);
    return null;
  }
  const dim = await dimensions(file);
  update(id, { state: "converting", durationS: Math.max(0, durationS), ...dim, ...(name.trim() ? { name: name.trim() } : {}) });
  convertInBackground(id, durationS).catch(() => {});
  return readMeta().find((x) => x.id === id) ?? null;
}

export function renameCapture(id: string, name: string): boolean {
  if (!name.trim() || !readMeta().some((c) => c.id === id)) return false;
  update(id, { name: name.trim() });
  return true;
}

/** Au démarrage : reprend ce qu'une coupure a laissé en route (page fermée, mise à jour, panne). */
export function recoverCaptures() {
  for (const c of readMeta()) {
    if (c.state !== "recording" && c.state !== "converting" && c.state !== "webm") continue;
    const file = path.join(CAPTURES_DIR, `${c.id}.webm`);
    if (!fs.existsSync(file) || fs.statSync(file).size === 0) {
      if (c.state === "recording") deleteCapture(c.id);
      continue;
    }
    update(c.id, { state: "converting" });
    convertInBackground(c.id, c.durationS).catch(() => {});
  }
}

/** Range une vidéo MP4 déjà prête (ex. une fusion de clips) dans les Enregistrements de la chaîne active. */
export async function registerCaptureFile(file: string, name: string): Promise<Capture> {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const dest = path.join(CAPTURES_DIR, `${id}.mp4`);
  fs.copyFileSync(file, dest);
  fs.rmSync(file, { force: true });
  const durationS = (await mediaDuration(dest)) ?? 0;
  const dim = await dimensions(dest);
  const capture: Capture = { id, name: name.trim() || id, file: `${id}.mp4`, url: `/public/captures/${id}.mp4`, durationS, ...dim, createdAt: Math.floor(Date.now() / 1000) };
  writeMeta([capture, ...readMeta()]);
  tagItem("capture", id);
  return capture;
}
