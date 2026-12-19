// Studio Miftâh : fabrique un épisode complet aux règles de la chaîne Miftâh.
// Couverture en première image, voix « grand-père » unique, clips NASA sans être vivant,
// aucune musique (bruitages graves et nappe grave sans paroles), verset récité d'un seul tenant
// avec le mot à mot surligné (données de miftahcoran.fr), question, hadith, épisode suivant, site.
import fs from "node:fs";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import express, { type Express } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { EventEmitter } from "node:events";
import { createHash } from "node:crypto";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { DATA_DIR, PUBLIC_DIR, RENDERS_DIR } from "../paths.js";
import { FFMPEG, ffmpeg, mediaDuration } from "../media.js";
import { getBundle } from "../recreate/render.js";
import { listModeles, voixPourMiftah } from "../voix/index.js";
import { pexelsSearch, pixabaySearch, type StockVideo } from "../recreate/stock.js";
import { M_GAP, type MiftahProps, type MiftahSegment, type MiftahSound, type MiftahVisual } from "../../video/miftahTypes.js";
import type { Word } from "../../video/types.js";

const execFileP = promisify(execFile);
const SITE = (process.env.MIFTAH_SITE || "https://miftahcoran.fr").replace(/\/$/, "");
const PUB_REL = "miftah";
const PUB = path.join(PUBLIC_DIR, PUB_REL);
const STATE = path.join(DATA_DIR, "miftah");
const CACHE = path.join(STATE, "cache");
const JOBS_FILE = path.join(STATE, "jobs.json");
// Dossier Miftâh du PC : MIFTAH_DIR dans .env, sinon E:\pro\10_Miftah s'il existe.
const MIFTAH_DIR = process.env.MIFTAH_DIR || (process.platform === "win32" && fs.existsSync("E:\\pro\\10_Miftah") ? "E:\\pro\\10_Miftah" : "");

export const HADITH = {
  text: "Celui qui indique un bien a la même récompense que celui qui le fait.",
  ref: "Rapporté par Muslim (1893)",
  spoken: "Le Prophète ﷺ a dit : celui qui indique un bien a la même récompense que celui qui le fait.",
};
export const RECITERS: Record<string, string> = {
  Hani_Rifai_192kbps: "Hani Ar-Rifai",
  Alafasy_128kbps: "Mishary Al-Afasy",
  "Abdurrahmaan_As-Sudais_192kbps": "Abdurrahman As-Sudais",
  Husary_64kbps: "Mahmoud Al-Husary",
  Minshawy_Murattal_128kbps: "Al-Minshawi",
  "Abu_Bakr_Ash-Shaatree_128kbps": "Abu Bakr Ash-Shatri",
  "Saood_ash-Shuraym_128kbps": "Saoud Ash-Shuraym",
  Abdul_Basit_Murattal_64kbps: "Abdul Basit",
};
export const VOICES = {
  naturelle: "Rémy, voix naturelle et fluide (gratuite)",
  "naturelle-posee": "Rémy, un peu plus posé (gratuite)",
  henri: "Henri, voix grave (gratuite)",
  elevenlabs: "ElevenLabs : ta voix ou une voix choisie (clé dans .env)",
  openai: "OpenAI, voix Onyx (clé dans .env)",
  "grand-pere": "Ancienne voix Yves (plus robotique)",
  tom: "Tom (Piper, si installé)",
} as const;
/** Voix Edge et débit pour chaque choix gratuit. */
const EDGE_OF: Record<string, { v: string; rate: string; pitch?: string }> = {
  naturelle: { v: "fr-FR-RemyMultilingualNeural", rate: process.env.MIFTAH_EDGE_RATE || "+4%" },
  "naturelle-posee": { v: "fr-FR-RemyMultilingualNeural", rate: "-2%" },
  henri: { v: "fr-FR-HenriNeural", rate: "+2%" },
  "grand-pere": { v: "fr-FR-YvesNeural", rate: "-7%", pitch: "-6Hz" },
  "grand-pere-doux": { v: "fr-FR-YvesNeural", rate: "-4%", pitch: "-3Hz" },
};
/** Passages qu'on peut remplacer par une voix importée (enregistrement perso, voix faite ailleurs). */
export const IMPORT_KEYS = ["verset", "question", "hadith", "suite", "site"] as const;
export const VOIX_DIR = path.join(PUBLIC_DIR, "miftah-voix");
/** Clips des vidéos Miftâh. MIFTAH_CLIPS_DIR dans .env pour les mettre sur un autre disque (17/12/2026 : F:\\Paysages). */
export const CLIPS_DIR = process.env.MIFTAH_CLIPS_DIR || path.join(PUBLIC_DIR, "miftah-clips");
export type MiftahVoice = keyof typeof VOICES | "grand-pere-doux" | `labo:${string}`;

// Mots qui signalent un être vivant à l'écran (personnes, animaux) : clip écarté d'office.
const LIVING = /\b(astronaut|astronauts|crew|people|person|man|woman|men|women|child|children|kid|interview|briefing|conference|press|speaks|speaker|talks|scientist|engineer|engineers|team|employee|students|student|portrait|face|hands?|animal|animals|bird|birds|fish|dog|cat|monkey|mouse|mice|insect|plant workers|spacewalk|eva|meeting|ceremony|award|visit|visitors|tour|presentation|lecture|launch party|crowd|public|family|director|administrator|says|explains|mules?|horses?|cows?|sheep|camels?|goats?|whales?|dolphins?|turtles?|penguins?|bears?|wildlife|this week|news|host|anchor|reporter|b-roll: (?:pack|team|crew)|pilot|pilots|researchers?|volunteers?|selfie)\b/i;

export const SceneIn = z.object({
  text: z.string().min(1),
  onScreen: z.string().optional().default(""),
  query: z.string().optional().default(""),
  clip: z.object({ url: z.string().url(), kind: z.enum(["video", "image"]), title: z.string().optional() }).nullable().optional(),
  /** Plans sur les mots : quand la voix dit ce mot, la vidéo change (fleurs, rivière, pluie…). */
  beats: z.array(z.object({ word: z.string().min(1), clip: z.object({ url: z.string().url(), kind: z.enum(["video", "image"]), title: z.string().optional() }) })).max(8).default([]),
  /** Bruitage qui va avec l'image (vent sur les montagnes, explosion d'étoile…) : fichier de data/public/miftah-sfx. */
  sfx: z.string().optional().default(""),
  sfxVolume: z.number().min(0).max(1).optional().default(0.35),
});
export const MiftahRequest = z.object({
  series: z.string().default("Science et Coran"),
  episode: z.number().int().min(1).default(1),
  title: z.string().min(1),
  subtitle: z.string().default(""),
  /** Voix de base, ou « labo:<id> » : une voix importée dans le labo des voix (clonée sur le PC). */
  voice: z.string().refine((v) => v in VOICES || v === "grand-pere-doux" || /^labo:[a-z0-9-]+$/.test(v), "voix inconnue").default("naturelle") as unknown as z.ZodType<MiftahVoice>,
  /** Voix importées : clé (scene-1…, verset, question, hadith, suite, site) vers un fichier de data/public/miftah-voix. */
  imports: z.record(z.string(), z.string()).default({}),
  /** Fond sonore sans musique : "auto" (change à chaque épisode), un fichier, "sourate:<récitateur>:<n°>" ou "aucun". */
  fond: z.string().default("auto"),
  sourate: z.number().int().min(1).max(114),
  from: z.number().int().min(1),
  to: z.number().int().min(1),
  reciter: z.string().default("Hani_Rifai_192kbps"),
  verseIntro: z.string().default(""),
  verseQuery: z.string().default(""),
  scenes: z.array(SceneIn).min(1).max(20),
  question: z.string().min(1),
  next: z.string().default(""),
  /** « court » (Fabrice, 18/12/2026, après 8 s de visionnage moyen) : le verset dès la première seconde avec une
   *  accroche écrite, puis les faits, un second verset, la question et la fin. Ni couverture, ni hadith, ni épisode suivant. */
  format: z.enum(["long", "court"]).default("long"),
  hook: z.string().default(""),
  verse2: z.object({ sourate: z.number().int().min(1).max(114), from: z.number().int().min(1), to: z.number().int().min(1), query: z.string().default("") }).optional(),
  palette: z.tuple([z.string(), z.string(), z.string()]).default(["#0b1030", "#e8c766", "#3b46c4"]),
});
export type MiftahReq = z.infer<typeof MiftahRequest>;

export type MiftahJob = {
  id: number;
  createdAt: number;
  status: "attente" | "en cours" | "terminé" | "erreur";
  step: string;
  progress: number;
  log: string[];
  request: MiftahReq;
  video?: string; // nom de fichier dans data/renders
  cover?: string;
  description?: string;
  exportedTo?: string;
  fondUsed?: string;
  error?: string;
  credits?: string[];
};

let jobs: MiftahJob[] = [];
/** « done » est émis à la fin d'un rendu réussi (l'équipe le met dans la file de publication). */
export const miftahEvents = new EventEmitter();
export const miftahJobs = () => jobs;
try {
  jobs = JSON.parse(fs.readFileSync(JOBS_FILE, "utf8")) as MiftahJob[];
  for (const j of jobs) if (j.status === "en cours" || j.status === "attente") Object.assign(j, { status: "erreur", error: "Rehook a été arrêté pendant le rendu" });
} catch {
  jobs = [];
}
const saveJobs = () => {
  fs.mkdirSync(STATE, { recursive: true });
  fs.writeFileSync(JOBS_FILE, JSON.stringify(jobs.slice(0, 60), null, 1));
};
export const miftahBusy = () => jobs.some((j) => j.status === "en cours");

// ---------- utilitaires ----------
const pad3 = (n: number) => String(n).padStart(3, "0");
const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "video";

async function getJson<T>(url: string, cacheName?: string): Promise<T> {
  const cf = cacheName ? path.join(CACHE, cacheName) : null;
  if (cf && fs.existsSync(cf)) return JSON.parse(fs.readFileSync(cf, "utf8")) as T;
  const r = await fetch(url, { headers: { "User-Agent": "Rehook-Miftah" } });
  if (!r.ok) throw new Error(`${url} : ${r.status}`);
  const txt = await r.text();
  if (cf) {
    fs.mkdirSync(path.dirname(cf), { recursive: true });
    fs.writeFileSync(cf, txt);
  }
  return JSON.parse(txt) as T;
}
async function download(url: string, dest: string, maxMb = 120): Promise<void> {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) return;
  // Fichier déjà dans data/public (clips préparés ou importés) : simple copie.
  const local = url.match(/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/public\/(.+)$/);
  if (local) {
    const rel = decodeURIComponent(local[1]);
    const clip = rel.startsWith("miftah-clips/") ? path.join(CLIPS_DIR, rel.slice("miftah-clips/".length)) : null;
    const f = clip ?? path.join(PUBLIC_DIR, rel);
    if (!(clip ? f.startsWith(CLIPS_DIR) : f.startsWith(PUBLIC_DIR)) || !fs.existsSync(f)) throw new Error("clip local introuvable : " + local[1]);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(f, dest);
    return;
  }
  const r = await fetch(url.replace(/^http:/, "https:").replace(/ /g, "%20"), { headers: { "User-Agent": "Rehook-Miftah" } });
  if (!r.ok) throw new Error(`téléchargement ${r.status} : ${url}`);
  const len = Number(r.headers.get("content-length") || 0);
  if (len > maxMb * 1024 * 1024) throw new Error(`fichier trop lourd (${Math.round(len / 1048576)} Mo)`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest + ".part", Buffer.from(await r.arrayBuffer()));
  fs.renameSync(dest + ".part", dest);
}

let rubber: boolean | null = null;
async function hasRubberband(): Promise<boolean> {
  if (rubber !== null) return rubber;
  try {
    const { stdout } = await execFileP(FFMPEG, ["-hide_banner", "-filters"], { maxBuffer: 4 * 1024 * 1024 });
    rubber = /\brubberband\b/.test(stdout);
  } catch {
    rubber = false;
  }
  return rubber;
}

// ---------- voix « grand-père » ----------
/** Chaîne de traitement : plus grave sans voix de dessin animé, plus chaude, un léger écho de pièce. */
async function grandpaFilter(pitch: number): Promise<string> {
  // Voix naturelle (demande de Fabrice, 14/12/2026 : « trop robotique et trop lente ») : pas de transposition ni d'écho,
  // seulement un peu de chaleur dans les graves et une légère douceur dans les aigus.
  if (pitch >= 0.999) return "equalizer=f=130:t=q:w=1:g=2.5,equalizer=f=4000:t=q:w=1.5:g=-1.5,loudnorm=I=-16:TP=-1.5";
  const shift = (await hasRubberband())
    ? `rubberband=pitch=${pitch}:formant=preserved`
    : `aresample=44100,asetrate=${Math.round(44100 * pitch)},aresample=44100,atempo=${(1 / pitch).toFixed(4)}`;
  return `${shift},equalizer=f=140:t=q:w=1:g=3,equalizer=f=3500:t=q:w=1.5:g=-2,lowpass=f=9000,aecho=0.8:0.5:38:0.12,loudnorm=I=-16:TP=-1.5`;
}

function spread(text: string, durationS: number, lead = 0.12): Word[] {
  const ws = text.split(/\s+/).filter(Boolean);
  const usable = Math.max(0.5, durationS - lead - 0.2);
  const wt = ws.map((w) => Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, "").length + 1));
  const tot = wt.reduce((a, b) => a + b, 0) || 1;
  let t = lead;
  return ws.map((w, i) => {
    const d = (wt[i] / tot) * usable;
    const o = { text: w, start: t, end: t + d };
    t += d;
    return o;
  });
}

/** Lit « Miftah » à la française, sans accent circonflexe qui gêne certaines voix. */
const spoken = (t: string) => t.replace(/Miftâh/g, "Miftah").replace(/miftahcoran\.fr/gi, "miftah coran point f r");

// ---------- arabe dit en arabe (règle de Fabrice, 14/12/2026) ----------
// ﷺ, les noms de sourates et tout passage marqué [[affiché|عربي]] sont dits par une voix arabe (R roulé, vraies lettres),
// le reste par la voix française. Les morceaux sont recollés en un seul fichier.
const SALLA = "صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ";
const AR_VOICE = () => process.env.MIFTAH_AR_VOICE || "ar-SA-HamedNeural";
let suraAr: string[] | null = null;
/** Noms vocalisés, contrôlés à l'écoute automatique (faster-whisper) : la voix arabe les lit mieux avec les voyelles. */
const SURA_VOC: Record<number, string> = { 13: "الرَّعْد", 21: "الأَنْبِيَاء", 55: "الرَّحْمَٰن", 78: "النَّبَإِ" };
async function suraArabicNames(): Promise<string[]> {
  if (suraAr) return suraAr;
  const m = await getJson<{ sura: [string, string][] }>(`${SITE}/mushaf.json`, "mushaf.json").catch(() => null);
  suraAr = m?.sura?.map((x) => x[0]) ?? [];
  return suraAr;
}
export const stripMarks = (t: string) => t.replace(/\[\[([^|\]]+)\|[^\]]+\]\]/g, "$1");
const noAccent = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** Remplacements « écrit → dit en arabe » pour un épisode : ﷺ et le nom de sa sourate. */
export async function arabicMap(sourate?: number): Promise<Record<string, string>> {
  const map: Record<string, string> = { "ﷺ": SALLA };
  if (sourate) {
    const names = await suraArabicNames();
    const s = await getJson<{ n: string }>(`${SITE}/s/${pad3(sourate)}.json`, `s-${pad3(sourate)}.json`).catch(() => null);
    const ar = SURA_VOC[sourate] ?? names[sourate - 1];
    if (s?.n && ar) {
      for (const k of [s.n, noAccent(s.n)]) {
        map[k] = ar;
        // « sourate Ar-Ra'd » est dit d'un bloc en arabe : « سُورَةُ الرَّعْد ».
        map["sourate " + k] = "سُورَةُ " + ar;
      }
    }
  }
  return map;
}
type Seg = { lang: "fr" | "ar"; show: string; say: string };
function segment(text: string, map: Record<string, string>): Seg[] {
  const keys = Object.keys(map).sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`\\[\\[([^|\\]]+)\\|([^\\]]+)\\]\\]${keys.length ? "|" + keys.join("|") : ""}`, "g");
  const out: Seg[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push({ lang: "fr", show: text.slice(last, m.index), say: text.slice(last, m.index) });
    out.push(m[1] ? { lang: "ar", show: m[1], say: m[2] } : { lang: "ar", show: m[0], say: map[m[0]] ?? map[noAccent(m[0])] });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ lang: "fr", show: text.slice(last), say: text.slice(last) });
  return out.filter((x) => x.say.trim() && /[\p{L}\p{N}]/u.test(x.say));
}
/** Voix arabe « même timbre » : fichiers déjà faits avec le clone de la voix Rémy (tools/voix-arabe.py), rangés par texte. */
export const VOIX_AR_DIR = path.join(PUBLIC_DIR, "miftah-voix-ar");
export const arKey = (text: string) => createHash("sha1").update(text.normalize("NFC").trim()).digest("hex").slice(0, 16);
/** Mots du verset de l'épisode, avec leur place dans la récitation : un mot arabe cité dans la narration
 *  (ex. [[awtâd|أَوْتَادًا]]) est dit par le récitateur lui-même, avec sa mélodie (Fabrice, 17/12/2026). */
let RECITED: { ar: string; file: string; start: number; end: number }[] = [];
const arBare = (t: string) => t.normalize("NFKD").replace(/[\p{M}\u0640]/gu, "").replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/\s+/g, " ").trim();
async function speakArabic(text: string, out: string) {
  const hit = RECITED.find((w) => arBare(w.ar) === arBare(text));
  if (hit) {
    await ffmpeg(["-ss", Math.max(0, hit.start - 0.04).toFixed(3), "-to", (hit.end + 0.12).toFixed(3), "-i", hit.file, "-af", "afade=t=in:d=0.02,areverse,afade=t=in:d=0.08,areverse,loudnorm=I=-16:TP=-1.5", "-ar", "44100", "-ac", "1", "-b:a", "160k", out]);
    return;
  }
  const cached = ["wav", "mp3"].map((e) => path.join(VOIX_AR_DIR, `${arKey(text)}.${e}`)).find((f) => fs.existsSync(f));
  if (cached) {
    // Les longues pauses à l'intérieur de la phrase sont ramenées à 0,08 s pour un débit continu.
    await ffmpeg(["-i", cached, "-af", "silenceremove=start_periods=1:start_threshold=-42dB,areverse,silenceremove=start_periods=1:start_threshold=-42dB,areverse,silenceremove=stop_periods=-1:stop_duration=0.12:stop_threshold=-40dB:stop_silence=0.08,loudnorm=I=-16:TP=-1.5", "-ar", "44100", "-ac", "1", "-b:a", "160k", out]);
    return;
  }
  // Repli : voix arabe d'Edge (timbre différent). Signalé dans le journal du rendu.
  const { MsEdgeTTS, OUTPUT_FORMAT } = await import("msedge-tts");
  const tts = new MsEdgeTTS();
  await tts.setMetadata(AR_VOICE(), OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
  const tmp = out + "-dir";
  fs.mkdirSync(tmp, { recursive: true });
  const r = await tts.toFile(tmp, text, { rate: "-4%" });
  tts.close();
  await ffmpeg(["-i", r.audioFilePath, "-af", "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,loudnorm=I=-16:TP=-1.5", "-ar", "44100", "-ac", "1", "-b:a", "160k", out]);
  fs.rmSync(tmp, { recursive: true, force: true });
}
/** Durée du silence au début d'un fichier (seuil -42 dB). */
async function leadingSilence(f: string): Promise<number> {
  const out = await new Promise<string>((res) => {
    const p = spawn(FFMPEG, ["-hide_banner", "-i", f, "-af", "silencedetect=n=-42dB:d=0.02", "-f", "null", "-"]);
    let e = "";
    p.stderr.on("data", (d) => (e += d));
    p.on("close", () => res(e));
    p.on("error", () => res(""));
  });
  const m = out.match(/silence_start: (-?[\d.]+)[\s\S]*?silence_end: ([\d.]+)/);
  return m && Number(m[1]) <= 0.01 ? Number(m[2]) : 0;
}
async function trimmedDuration(f: string): Promise<number | null> {
  const tmp = f + ".trim.wav";
  await ffmpeg(["-i", f, "-af", "silenceremove=start_periods=1:start_threshold=-42dB,areverse,silenceremove=start_periods=1:start_threshold=-42dB,areverse", tmp]);
  const d = await mediaDuration(tmp);
  fs.rmSync(tmp, { force: true });
  return d;
}
/** Comme speak(), mais les passages arabes (map ou [[affiché|عربي]]) sont dits en arabe. */
export async function speakMixed(text: string, voice: MiftahVoice, dir: string, name: string, map: Record<string, string>) {
  const segs = segment(text, map);
  const clean = text.replace(/\[\[([^|\]]+)\|[^\]]+\]\]/g, "$1");
  if (!segs.some((x) => x.lang === "ar") || voice === "elevenlabs" || voice === "openai") return speak(clean.replace(/ﷺ/g, ", paix et bénédiction sur lui,"), voice, dir, name);
  const parts: { file: string; d: number; words: Word[] }[] = [];
  for (const [i, sg] of segs.entries()) {
    if (sg.lang === "fr") {
      const r = await speak(sg.say.trim(), voice, dir, `${name}-p${i}`);
      parts.push({ file: r.file, d: r.durationS, words: r.words });
    } else {
      const f = path.join(dir, `${name}-p${i}.mp3`);
      await speakArabic(sg.say, f);
      const d = (await mediaDuration(f)) ?? 1;
      parts.push({ file: f, d, words: spread(sg.show, d, 0.02) });
    }
  }
  // Petit souffle entre les morceaux, puis un seul fichier.
  const out = path.join(dir, name + ".mp3");
  // Raccord serré entre le français et l'arabe : on enlève les silences de bord de chaque morceau.
  const gap = 0.06;
  const trims: number[] = [];
  for (const p of parts) {
    const lead = await leadingSilence(p.file);
    trims.push(lead);
  }
  const inputs = parts.flatMap((p) => ["-i", p.file]);
  const fl = parts.map((_, i) => `[${i}:a]aresample=44100,aformat=channel_layouts=mono,silenceremove=start_periods=1:start_threshold=-42dB,areverse,silenceremove=start_periods=1:start_threshold=-42dB,areverse,apad=pad_dur=${gap}[a${i}]`).join(";") + ";" + parts.map((_, i) => `[a${i}]`).join("") + `concat=n=${parts.length}:v=0:a=1,loudnorm=I=-16:TP=-1.5[o]`;
  await ffmpeg([...inputs, "-filter_complex", fl, "-map", "[o]", "-ar", "44100", "-b:a", "160k", out]);
  let t = 0;
  const words: Word[] = [];
  for (const [i, p] of parts.entries()) {
    const kept = (await trimmedDuration(p.file)) ?? p.d;
    for (const w of p.words) words.push({ text: w.text, start: Math.max(0, w.start - trims[i]) + t, end: Math.max(0, w.end - trims[i]) + t });
    t += kept + gap;
  }
  for (const p of parts) fs.rmSync(p.file, { force: true });
  const d = (await mediaDuration(out)) ?? t;
  return { file: out, durationS: d, words };
}

export async function speak(text: string, voice: MiftahVoice, dir: string, name: string): Promise<{ file: string; durationS: number; words: Word[] }> {
  fs.mkdirSync(dir, { recursive: true });
  if (voice.startsWith("labo:")) {
    // Voix du labo (échantillon importé par Fabrice, clonée sur le PC).
    const out = path.join(dir, name + ".mp3");
    // « douas » : écrit « dou-wa » pour forcer deux syllables (sinon la voix clonée dit « doigts ») ; adresse du site épelée.
    await voixPourMiftah(spoken(text).replace(/point f r/g, "point èf èr").replace(/\bdou(?:’|')?as?\b/gi, "dou-wa"), voice.slice(5), out);
    const d = (await mediaDuration(out)) ?? 3;
    return { file: out, durationS: d, words: spread(text, d) };
  }
  // « douas » : la voix dit « doigts » (une syllabe) ou « du-as ». Fabrice veut « dou-a » (18/12/2026) :
  // on fait dire « doux » puis « a », collés sans blanc, dans la même voix.
  const dm = /\bdou(?:’|')?as?\b/i.exec(text);
  if (dm && voice !== "elevenlabs" && voice !== "openai") {
    const a = await speak(text.slice(0, dm.index) + "doux", voice, dir, name + "-d1");
    const b = await speak("a" + text.slice(dm.index + dm[0].length), voice, dir, name + "-d2");
    const out = path.join(dir, name + ".mp3");
    const tr = "silenceremove=start_periods=1:start_threshold=-42dB,areverse,silenceremove=start_periods=1:start_threshold=-42dB,areverse";
    await ffmpeg(["-i", a.file, "-i", b.file, "-filter_complex", `[0:a]${tr},apad=pad_dur=0.04[x];[1:a]${tr},atempo=0.5,apad=pad_dur=0.2[y];[x][y]concat=n=2:v=0:a=1,loudnorm=I=-16:TP=-1.5[o]`, "-map", "[o]", "-ar", "44100", "-b:a", "160k", out]);
    const da = (await trimmedDuration(a.file)) ?? a.durationS;
    const da2 = da + 0.04;
    const words = [...a.words.slice(0, -1), ...(a.words.length ? [{ ...a.words[a.words.length - 1], text: dm[0] }] : []), ...b.words.slice(1).map((w) => ({ ...w, start: w.start + da2, end: w.end + da2 }))];
    fs.rmSync(a.file, { force: true });
    fs.rmSync(b.file, { force: true });
    return { file: out, durationS: (await mediaDuration(out)) ?? da + b.durationS, words };
  }
  const raw = path.join(dir, name + "-brut");
  const out = path.join(dir, name + ".mp3");
  let words: Word[] = [];
  if (voice === "tom" && process.env.PIPER_MODEL) {
    await new Promise<void>((res, rej) => {
      const p = spawn(process.env.PIPER_BIN || "piper", ["--model", process.env.PIPER_MODEL!, "--length_scale", "1.3", "--sentence_silence", "0.45", "--output_file", raw + ".wav"]);
      let err = "";
      p.stderr.on("data", (d) => (err += d));
      p.on("error", rej);
      p.on("close", (c) => (c === 0 ? res() : rej(new Error("piper : " + err.slice(-300)))));
      p.stdin.end(spoken(text));
    });
    await ffmpeg(["-i", raw + ".wav", "-af", await grandpaFilter(0.9), "-ar", "44100", "-b:a", "160k", out]);
    fs.rmSync(raw + ".wav", { force: true });
  } else if (voice === "elevenlabs" || voice === "openai") {
    const key = voice === "elevenlabs" ? process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_VOICE_ID : process.env.OPENAI_API_KEY;
    if (!key) throw new Error(voice === "elevenlabs" ? "Voix ElevenLabs : mets ELEVENLABS_API_KEY et ELEVENLABS_VOICE_ID dans E:\\REHOOK\\.env" : "Voix OpenAI : mets OPENAI_API_KEY dans E:\\REHOOK\\.env");
    const r =
      voice === "elevenlabs"
        ? await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${process.env.ELEVENLABS_VOICE_ID}?output_format=mp3_44100_128`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "xi-api-key": process.env.ELEVENLABS_API_KEY! },
            body: JSON.stringify({ text: spoken(text), model_id: process.env.ELEVENLABS_MODEL || "eleven_multilingual_v2", voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.2 } }),
          })
        : await fetch("https://api.openai.com/v1/audio/speech", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
            body: JSON.stringify({ model: process.env.OPENAI_TTS_MODEL || "gpt-4o-mini-tts", voice: process.env.OPENAI_TTS_VOICE || "onyx", input: spoken(text), instructions: "Voix française d'un grand-père sage et chaleureux, débit naturel, ton calme et rassurant.", response_format: "mp3" }),
          });
    if (!r.ok) throw new Error(`${voice} a répondu ${r.status} : ${(await r.text()).slice(0, 200)}`);
    fs.writeFileSync(raw + ".mp3", Buffer.from(await r.arrayBuffer()));
    await ffmpeg(["-i", raw + ".mp3", "-af", "loudnorm=I=-16:TP=-1.5", "-ar", "44100", "-b:a", "160k", out]);
    fs.rmSync(raw + ".mp3", { force: true });
  } else {
    const { MsEdgeTTS, OUTPUT_FORMAT } = await import("msedge-tts");
    const ev = EDGE_OF[voice] ?? EDGE_OF.naturelle;
    const tts = new MsEdgeTTS();
    await tts.setMetadata((voice === "naturelle" && process.env.MIFTAH_EDGE_VOICE) || ev.v, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, { wordBoundaryEnabled: true });
    const tmp = raw + "-dir";
    fs.mkdirSync(tmp, { recursive: true });
    const safe = spoken(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const r = await tts.toFile(tmp, safe, ev.pitch ? { rate: ev.rate, pitch: ev.pitch } : { rate: ev.rate });
    tts.close();
    try {
      const meta = JSON.parse(fs.readFileSync(r.metadataFilePath!, "utf8")) as unknown;
      const walk = (x: unknown): void => {
        if (Array.isArray(x)) return x.forEach(walk);
        if (x && typeof x === "object") {
          const o = x as { Type?: string; Data?: { Offset?: number; Duration?: number; text?: { Text?: string } } };
          if (o.Type === "WordBoundary" && o.Data?.text?.Text) {
            const s = (o.Data.Offset ?? 0) / 1e7;
            words.push({ text: o.Data.text.Text, start: s, end: s + (o.Data.Duration ?? 0) / 1e7 });
          } else Object.values(o).forEach(walk);
        }
      };
      walk(meta);
    } catch {
      words = [];
    }
    // Voix naturelle : aucun traitement qui la rendrait métallique, juste le volume.
    await ffmpeg(["-i", r.audioFilePath, "-af", ev.pitch ? await grandpaFilter(1) : "loudnorm=I=-16:TP=-1.5", "-ar", "44100", "-b:a", "160k", out]);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const d = (await mediaDuration(out)) ?? 3;
  // Les mots affichés reprennent l'écriture du texte (Miftâh, ponctuation), pas celle envoyée à la voix.
  const shown = text.split(/\s+/).filter(Boolean);
  if (words.length && words.length === shown.length) words = words.map((w, i) => ({ ...w, text: shown[i] }));
  else words = spread(text, d);
  return { file: out, durationS: d, words };
}

// ---------- contrôle « aucun être vivant » sur les images du clip (si la clé Anthropic est là) ----------
async function frameShots(file: string, dir: string, name: string): Promise<string[]> {
  const d = (await mediaDuration(file)) ?? 6;
  const out: string[] = [];
  for (const [k, r] of [0.15, 0.5, 0.85].entries()) {
    const f = path.join(dir, `${name}-ctrl-${k}.jpg`);
    await ffmpeg(["-ss", String((d * r).toFixed(2)), "-i", file, "-frames:v", "1", "-vf", "scale=360:-2", "-q:v", "5", f]);
    if (fs.existsSync(f)) out.push(f);
  }
  return out;
}

/** true si une personne, un animal ou une partie du corps est visible. null si le contrôle n'est pas possible. */
async function hasLiving(images: string[]): Promise<boolean | null> {
  if (!process.env.ANTHROPIC_API_KEY || !images.length) return null;
  try {
    const workspace = process.env.ANTHROPIC_WORKSPACE_ID;
    const client = new Anthropic(workspace ? { defaultHeaders: { "anthropic-workspace-id": workspace } } : {});
    const r = await client.messages.create({
      model: process.env.MIFTAH_VISION_MODEL || "claude-haiku-5-5",
      max_tokens: 10,
      messages: [
        {
          role: "user",
          content: [
            ...images.map((f) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: fs.readFileSync(f).toString("base64") } })),
            { type: "text" as const, text: "Sur une de ces images, voit-on un être humain, un animal, un visage, une main ou une silhouette (même petite, même dessinée), ou bien un logo, un filigrane ou un texte incrusté bien visible ? Réponds seulement OUI ou NON." },
          ],
        },
      ],
    });
    const t = r.content.map((c) => (c.type === "text" ? c.text : "")).join("").toUpperCase();
    return t.includes("OUI");
  } catch {
    return null;
  }
}

// ---------- images NASA (domaine public, sans clé) ----------
export type NasaHit = { id: string; title: string; kind: "video" | "image"; thumb: string | null; url: string; living: boolean };

export async function nasaSearch(q: string, kind: "video" | "image" = "video"): Promise<NasaHit[]> {
  if (!q.trim()) return [];
  const data = await getJson<{ collection: { items: { href: string; data: { nasa_id: string; title: string; description?: string; keywords?: string[] }[]; links?: { href: string; rel: string }[] }[] } }>(
    `https://images-api.nasa.gov/search?q=${encodeURIComponent(q)}&media_type=${kind}&page_size=40`,
  );
  return data.collection.items.slice(0, 40).map((it) => {
    const d = it.data[0];
    const txt = `${d.title} ${d.description ?? ""} ${(d.keywords ?? []).join(" ")}`;
    return {
      id: d.nasa_id,
      title: d.title,
      kind,
      thumb: it.links?.find((l) => l.rel === "preview")?.href ?? null,
      url: it.href,
      living: LIVING.test(txt),
    };
  });
}

/** Vidéos libres de Wikimedia Commons : seulement domaine public ou CC0 (règle de Fabrice), jamais une licence avec conditions. */
export async function commonsSearch(q: string): Promise<(NasaHit & { license: string; source: string })[]> {
  if (!q.trim()) return [];
  const u = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrsearch=${encodeURIComponent("filetype:video " + q)}&gsrnamespace=6&gsrlimit=50&prop=imageinfo&iiprop=url|extmetadata|size|mime&iiurlwidth=320`;
  const r = await fetch(u, { headers: { "User-Agent": "Rehook-Miftah/1.0 (https://github.com/khalidawi44/rehook)" } });
  if (!r.ok) throw new Error(`Wikimedia Commons a répondu ${r.status}`);
  const d = (await r.json()) as { query?: { pages?: Record<string, { title: string; imageinfo?: { url: string; thumburl?: string; size: number; descriptionurl?: string; extmetadata?: Record<string, { value?: string }> }[] }> } };
  const out: (NasaHit & { license: string; source: string })[] = [];
  for (const p of Object.values(d.query?.pages ?? {})) {
    const ii = p.imageinfo?.[0];
    if (!ii) continue;
    const em = ii.extmetadata ?? {};
    const lic = `${em.License?.value ?? ""} ${em.LicenseShortName?.value ?? ""}`;
    // Règle de Fabrice (15/12/2026) : domaine public, CC0, ou CC BY / CC BY-SA avec l'auteur cité. Jamais NC (pas d'usage commercial) ni ND (pas de recadrage).
    if (/\b(nc|nd)\b|non-?commercial|noderiv/i.test(lic)) continue;
    if (!/(^|\s)(pd|cc0|public domain|domaine public|cc[- ]by)/i.test(lic)) continue;
    if (ii.size > 115 * 1024 * 1024) continue;
    const desc = `${p.title} ${(em.ImageDescription?.value ?? "").replace(/<[^>]+>/g, " ")} ${em.Categories?.value ?? ""}`;
    const author = (em.Artist?.value ?? "").replace(/<[^>]+>/g, "").trim().slice(0, 80);
    const licName = (em.LicenseShortName?.value ?? "domaine public").replace(/<[^>]+>/g, "");
    out.push({ id: p.title, title: p.title.replace(/^File:/, "").replace(/\.[^.]+$/, "") + (author && !/^pd|cc0|public/i.test(licName) ? `, auteur : ${author}` : ""), kind: "video", thumb: ii.thumburl ?? null, url: ii.url, living: LIVING.test(desc), license: licName, source: ii.descriptionurl ?? ii.url });
  }
  return out;
}

/** Toutes les vidéos libres : Pexels et Pixabay (si les clés sont dans .env, fichiers sans filigrane), NASA, Wikimedia Commons. Vidéos seulement. */
export async function libresSearch(q: string): Promise<(NasaHit & { license: string; source: string })[]> {
  const fromStock = (v: StockVideo, who: string) => {
    const f = [...v.files].sort((a, b) => Math.abs(a.height - 1920) - Math.abs(b.height - 1920))[0];
    return f ? { id: v.id, title: `${v.credit}`, kind: "video" as const, thumb: v.thumb || null, url: f.link, living: LIVING.test(v.url), license: `licence ${who}`, source: v.url } : null;
  };
  const [px, pb, na, co] = await Promise.all([
    process.env.PEXELS_API_KEY ? pexelsSearch(q, 15).then((l) => l.map((v) => fromStock(v, "Pexels"))).catch(() => []) : Promise.resolve([]),
    process.env.PIXABAY_API_KEY ? pixabaySearch(q, 15).then((l) => l.map((v) => fromStock(v, "Pixabay"))).catch(() => []) : Promise.resolve([]),
    nasaSearch(q, "video").then((l) => l.map((h) => ({ ...h, license: "domaine public", source: h.url }))).catch(() => []),
    commonsSearch(q).catch(() => []),
  ]);
  return [...px, ...pb, ...na, ...co].filter((x): x is NasaHit & { license: string; source: string } => !!x);
}

/** Résout la collection NASA vers un fichier jouable de taille raisonnable. */
async function nasaAsset(collectionUrl: string, kind: "video" | "image"): Promise<string> {
  const list = await getJson<string[]>(collectionUrl.replace(/ /g, "%20"));
  const pick = (suffixes: string[]) => suffixes.map((s) => list.find((u) => u.toLowerCase().endsWith(s))).find(Boolean);
  const u = kind === "video" ? pick(["~mobile.mp4", "~small.mp4", "~preview.mp4", "~medium.mp4", "~large.mp4", "~orig.mp4"]) : pick(["~large.jpg", "~medium.jpg", "~orig.jpg", "~small.jpg"]);
  if (!u) throw new Error("aucun fichier utilisable dans " + collectionUrl);
  return u;
}

async function visualFor(dir: string, rel: string, name: string, clip: { url: string; kind: "video" | "image" } | null | undefined, query: string, log: (l: string) => void, credits: string[]): Promise<MiftahVisual> {
  const empty: MiftahVisual = { video: null, videoDurationS: null, image: null };
  const tryOne = async (c: { url: string; kind: "video" | "image"; title?: string }, auto = false): Promise<MiftahVisual> => {
    // Clip de « Mes vidéos » : la source d'origine est dans le fichier .json à côté.
    const loc = c.url.match(/\/public\/miftah-clips\/([^/?#]+)$/);
    if (loc && !c.title) {
      try {
        const m = JSON.parse(fs.readFileSync(path.join(CLIPS_DIR, decodeURIComponent(loc[1]) + ".json"), "utf8")) as { title?: string; source?: string };
        c = { ...c, title: m.source ? `${m.title ?? loc[1]} : ${m.source}` : m.title };
      } catch {
        /* pas de fiche */
      }
    }
    const isCollection = /collection\.json$/i.test(c.url);
    const src = isCollection ? await nasaAsset(c.url, c.kind) : c.url;
    const ext = c.kind === "video" ? ".mp4" : path.extname(new URL(src).pathname) || ".jpg";
    const f = path.join(dir, name + ext);
    await download(src, f);
    // Clip local (préparé dans data/public) : le titre porte déjà la source d'origine.
    const credit = /^https?:\/\/(localhost|127\.0\.0\.1)/.test(src)
      ? c.title ?? path.basename(src)
      : /wikimedia\.org/.test(src)
        ? `${c.title ?? path.basename(src)} (Wikimedia Commons) : ${src}`
        : /pexels|pixabay|vimeo/.test(src)
          ? `${c.title ?? path.basename(src)}`
        : `${c.title ?? path.basename(src)} (NASA, domaine public) : ${src}`;
    // Règle de Fabrice (14/12/2026) : des vidéos, jamais d'images fixes.
    if (c.kind === "image") throw new Error("image fixe refusée : uniquement des vidéos");
    if (c.kind !== "video") {
      if (auto) {
        const small = path.join(dir, name + "-ctrl.jpg");
        await ffmpeg(["-i", f, "-vf", "scale=360:-2", "-q:v", "5", small]);
        if ((await hasLiving([small])) === true) throw new Error("être vivant visible, image écartée");
      }
      credits.push(credit);
      return { ...empty, image: `${rel}/${name}${ext}` };
    }
    // on ré-encode en 1080 de large, muet, pour un rendu fluide
    const f2 = path.join(dir, name + "-v.mp4");
    await ffmpeg(["-i", f, "-an", "-vf", "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-t", "40", f2]);
    fs.rmSync(f, { force: true });
    if (auto && (await hasLiving(await frameShots(f2, dir, name))) === true) {
      fs.rmSync(f2, { force: true });
      throw new Error("être vivant visible, clip écarté");
    }
    const d = (await mediaDuration(f2)) ?? 8;
    credits.push(credit);
    return { video: `${rel}/${name}-v.mp4`, videoDurationS: d, image: null, videoStartS: d > 14 ? Math.min(4, d / 4) : 0 };
  };
  try {
    if (clip) return await tryOne(clip);
    if (query.trim()) {
      for (const kind of ["libres"] as const) {
        const hits = (await libresSearch(query)).filter((h) => !h.living).map((h) => ({ ...h, kind: "video" as const, title: `${h.title}, ${h.license} : ${h.source}` }));
        for (const h of hits.slice(0, 4)) {
          try {
            return await tryOne({ url: h.url, kind: "video", title: h.title }, true);
          } catch (e) {
            log(`image « ${query} » : ${(e as Error).message}`);
          }
        }
      }
      // Aucune vidéo pour cette recherche : on prend une vidéo de secours (Terre vue de l'espace), jamais une photo.
      for (const q of ["earth from space station", "earth view ISS", "ocean from space"]) {
        for (const h of (await nasaSearch(q, "video")).filter((x) => !x.living).slice(0, 4)) {
          try {
            log(`aucune vidéo pour « ${query} » : vidéo de secours « ${h.title} »`);
            return await tryOne({ url: h.url, kind: "video", title: h.title }, true);
          } catch (e) {
            log(`secours : ${(e as Error).message}`);
          }
        }
      }
      throw new Error(`aucune vidéo NASA trouvée pour « ${query} »`);
    }
  } catch (e) {
    throw new Error(`plan ${name} : ${(e as Error).message}`);
  }
  throw new Error(`plan ${name} : aucune vidéo choisie ni recherche`);
}

// ---------- verset (données de miftahcoran.fr, audio everyayah) ----------
type SuraJson = { s: number; n: string; ay: { a: string; fr: string }[][] };
export async function suraInfo(s: number) {
  const d = await getJson<SuraJson>(`${SITE}/s/${pad3(s)}.json`, `s-${pad3(s)}.json`);
  return { name: d.n, verses: d.ay.length };
}

async function buildVerse(req: MiftahReq, dir: string, rel: string, log: (l: string) => void) {
  const s = req.sourate;
  const sura = await getJson<SuraJson>(`${SITE}/s/${pad3(s)}.json`, `s-${pad3(s)}.json`);
  const tr = await getJson<[string, string][]>(`${SITE}/tr/${pad3(s)}.json`, `tr-hamidullah-${pad3(s)}.json`);
  const tm = await getJson<number[][]>(`${SITE}/t/${req.reciter}/${pad3(s)}.json`, `t-${req.reciter}-${pad3(s)}.json`).catch(() => null);
  const from = Math.max(1, req.from);
  const to = Math.min(sura.ay.length, Math.max(from, req.to));
  const parts: { file: string; startS: number }[] = [];
  const words: NonNullable<MiftahSegment["verseWords"]> = [];
  const translation: NonNullable<MiftahSegment["translation"]> = [];
  let t = 0;
  RECITED = [];
  for (let a = from; a <= to; a++) {
    const name = `ayah-${pad3(s)}${pad3(a)}.mp3`;
    const cached = path.join(CACHE, req.reciter, name);
    await download(`https://everyayah.com/data/${req.reciter}/${pad3(s)}${pad3(a)}.mp3`, cached);
    fs.copyFileSync(cached, path.join(dir, name));
    const d = (await mediaDuration(cached)) ?? 5;
    parts.push({ file: `${rel}/${name}`, startS: t });
    const ws = sura.ay[a - 1];
    const tt = tm?.[a - 1] ?? [];
    ws.forEach((w, i) => {
      const st = tt[i * 2] != null ? tt[i * 2] / 1000 : (i / ws.length) * d;
      const en = tt[i * 2 + 1] != null ? tt[i * 2 + 1] / 1000 : ((i + 1) / ws.length) * d;
      words.push({ ar: w.a, fr: w.fr, start: t + st, end: t + en, verse: a });
      RECITED.push({ ar: w.a, file: cached, start: st, end: en });
    });
    translation.push({ verse: a, text: (tr[a - 1]?.[0] ?? "").replace(/\[\d+\]/g, "").trim(), start: t, end: t + d });
    t += d;
  }
  log(`verset : ${sura.n} ${s}:${from}${to > from ? "-" + to : ""}, ${t.toFixed(1)} s, mot à mot ${tm ? "minuté" : "réparti (pas de minutage pour ce récitateur)"}`);
  return { parts, words, translation, durationS: t + 0.6, ref: `${sura.n} ${s}:${from}${to > from ? "-" + to : ""}`, suraName: sura.n, from, to, firstTr: translation.map((x) => x.text).join(" ") };
}

// ---------- sons graves (aucune musique) ----------
function userSound(kind: "boum" | "nappe"): string | null {
  const dirs = [path.join(PUBLIC_DIR, "miftah-sons"), MIFTAH_DIR ? path.join(MIFTAH_DIR, "son") : ""].filter(Boolean);
  const re = kind === "boum" ? /(boum|nova|impact|explosion)/i : /(nappe|hum|voix|drone)/i;
  const pref = kind === "nappe" ? /fond-sans-musique/i : /grondement|boum/i;
  for (const d of dirs) {
    try {
      const L = fs.readdirSync(d).filter((x) => /\.(wav|mp3|m4a|ogg)$/i.test(x));
      const f = L.find((x) => pref.test(x)) ?? L.find((x) => re.test(x));
      if (f) return path.join(d, f);
    } catch {
      // dossier absent
    }
  }
  return null;
}

// ---------- fonds sonores sans musique (changent d'un épisode à l'autre) ----------
export const FONDS_DIR = path.join(PUBLIC_DIR, "miftah-fonds");
const FOND_RE = /(fond|nachid|nasheed|nashid|voix-graves|nappe|background|ambiance|soicey)/i;
export function listFonds(): { name: string; path: string; url: string | null }[] {
  const out: { name: string; path: string; url: string | null }[] = [];
  const seen = new Set<string>();
  const add = (d: string, all: boolean, pubRel: string | null) => {
    try {
      for (const f of fs.readdirSync(d)) {
        if (!/\.(wav|mp3|m4a|ogg|opus|webm|aac|flac)$/i.test(f) || f.startsWith(".")) continue;
        if (!all && !FOND_RE.test(f)) continue;
        if (seen.has(f)) continue;
        seen.add(f);
        out.push({ name: f, path: path.join(d, f), url: pubRel ? `/public/${pubRel}/${encodeURIComponent(f)}` : null });
      }
    } catch {
      /* dossier absent */
    }
  };
  add(FONDS_DIR, true, "miftah-fonds");
  add(path.join(PUBLIC_DIR, "miftah-sons"), false, "miftah-sons");
  add(path.join(PUBLIC_DIR, "music"), false, "music");
  if (MIFTAH_DIR) add(path.join(MIFTAH_DIR, "son"), false, null);
  return out;
}
/** Récitation d'une sourate mise bout à bout (fond sous la narration, très bas). */
async function sourateFond(reciter: string, n: number, minS: number, dir: string): Promise<string> {
  const sura = await getJson<SuraJson>(`${SITE}/s/${pad3(n)}.json`, `s-${pad3(n)}.json`);
  const files: string[] = [];
  let total = 0;
  for (let a = 1; a <= Math.min(sura.ay.length, 60) && total < minS; a++) {
    const f = path.join(CACHE, reciter, `${pad3(n)}${pad3(a)}.mp3`);
    await download(`https://everyayah.com/data/${reciter}/${pad3(n)}${pad3(a)}.mp3`, f);
    files.push(f);
    total += (await mediaDuration(f)) ?? 8;
  }
  const out = path.join(dir, "fond-sourate.mp3");
  const inputs = files.flatMap((f) => ["-i", f]);
  await ffmpeg([...inputs, "-filter_complex", files.map((_, i) => `[${i}:a]aresample=44100[a${i}]`).join(";") + ";" + files.map((_, i) => `[a${i}]`).join("") + `concat=n=${files.length}:v=0:a=1[o]`, "-map", "[o]", "-ac", "2", out]);
  return out;
}
/** Choisit le fond : celui demandé, ou en « auto » un fond différent de l'épisode précédent. */
async function pickFond(req: MiftahReq, dir: string, total: number, log: (l: string) => void): Promise<{ file: string | null; label: string; volume: number }> {
  const want = req.fond.trim();
  if (want === "aucun") return { file: null, label: "aucun", volume: 0 };
  const sm = want.match(/^sourate:([^:]+):(\d+)$/);
  if (sm) return { file: await sourateFond(sm[1], Number(sm[2]), total, dir), label: want, volume: 0.11 };
  const L = listFonds();
  if (want !== "auto") {
    const f = L.find((x) => x.name === want);
    // Musique de documentaire (Fabrice, 18/12/2026) : plus bas qu'un fond de voix, la narration passe devant.
    if (f) return { file: f.path, label: f.name, volume: /^musique-/.test(path.basename(f.path)) ? 0.16 : 0.22 };
    log(`fond « ${want} » introuvable : choix automatique`);
  }
  if (!L.length) return { file: null, label: "synthèse", volume: 0.22 };
  const used = jobs.filter((j) => j.status === "terminé" && j.fondUsed).sort((a, b) => b.createdAt - a.createdAt).map((j) => j.fondUsed);
  const pick = L.find((x) => !used.slice(0, Math.max(1, L.length - 1)).includes(x.name)) ?? L[used.length % L.length];
  return { file: pick.path, label: pick.name, volume: 0.22 };
}

async function makeSounds(dir: string, rel: string, total: number, fond: string | null): Promise<{ boom: string; nappe: string }> {
  const boom = path.join(dir, "boum.wav");
  const nappe = path.join(dir, "nappe.wav");
  const ub = userSound("boum");
  if (ub) await ffmpeg(["-i", ub, "-t", "8", "-ar", "44100", "-ac", "2", boom]);
  else
    // grondement grave et long, avec souffle : bruit brun filtré + sinus qui descend
    await ffmpeg([
      "-f", "lavfi", "-i", "anoisesrc=color=brown:amplitude=0.9:d=6:r=44100",
      "-f", "lavfi", "-i", "aevalsrc='0.8*sin(2*PI*(52-14*t)*t)*exp(-0.7*t)':s=44100:d=6",
      "-filter_complex", "[0]lowpass=f=110,volume=1.4[n];[1]volume=1[s];[n][s]amix=inputs=2:normalize=0,afade=t=in:d=0.05,afade=t=out:st=2:d=4,aecho=0.8:0.6:120|260:0.25|0.15,loudnorm=I=-14:TP=-1[o]",
      "-map", "[o]", "-ac", "2", boom,
    ]);
  const un = fond;
  const d = Math.ceil(total + 2);
  if (un) {
    // Boucle sans couture (Fabrice, 19/12/2026 : « bruits bizarres » à la reprise) : chaque reprise du morceau
    // se fond sur 3 s dans la fin du précédent, au lieu d'un raccord sec.
    const len = (await mediaDuration(un).catch(() => 0)) ?? 0;
    const n = len > 8 ? Math.max(1, Math.ceil(d / (len - 3)) ) : 1;
    if (n <= 1) await ffmpeg(["-i", un, "-t", String(d), "-ar", "44100", "-ac", "2", nappe]);
    else {
      const ins = Array.from({ length: n }, () => ["-i", un]).flat();
      let chain = "[0:a]aresample=44100,aformat=channel_layouts=stereo[a0]";
      for (let k = 1; k < n; k++) chain += `;[${k}:a]aresample=44100,aformat=channel_layouts=stereo[b${k}];[a${k - 1}][b${k}]acrossfade=d=3:c1=tri:c2=tri[a${k}]`;
      await ffmpeg([...ins, "-filter_complex", chain, "-map", `[a${n - 1}]`, "-t", String(d), "-ac", "2", nappe]);
    }
  }
  else
    // nappe grave sans paroles : accord bas qui respire lentement, filtré comme une voix fermée (« oum »)
    await ffmpeg([
      "-f", "lavfi", "-i", `aevalsrc='(0.30*sin(2*PI*98*t)+0.18*sin(2*PI*147.3*t+0.6*sin(2*PI*0.21*t))+0.12*sin(2*PI*196.4*t)+0.06*sin(2*PI*294*t))*(0.65+0.35*sin(2*PI*0.09*t))':s=44100:d=${d}`,
      "-f", "lavfi", "-i", `anoisesrc=color=brown:amplitude=0.25:d=${d}:r=44100`,
      "-filter_complex", "[0]lowpass=f=520,equalizer=f=300:t=q:w=1:g=4[v];[1]lowpass=f=240[n];[v][n]amix=inputs=2:normalize=0,aecho=0.8:0.7:260|540:0.3|0.2,afade=t=in:d=2,loudnorm=I=-24:TP=-3[o]",
      "-map", "[o]", "-ac", "2", nappe,
    ]);
  return { boom: `${rel}/boum.wav`, nappe: `${rel}/nappe.wav` };
}

// ---------- description ----------
export function description(req: MiftahReq, ref: string, verseText: string, reciterName: string, network: "tiktok" | "instagram" | "youtube"): string {
  const tags = "#coran #quran #islam #apprendrelarabe #miftah";
  const lines = [
    network === "youtube" ? `${req.series}, épisode ${req.episode} : ${req.title} #Shorts` : "",
    stripMarks(req.question),
    "",
    `« ${verseText} » (${ref}, traduction Muhammad Hamidullah)`,
    `Récitation : ${reciterName}`,
    "",
    `Le Prophète ﷺ a dit : « ${HADITH.text} » (Muslim 1893). ${network === "instagram" ? "Lien dans la bio : miftahcoran.fr" : "https://miftahcoran.fr"}`,
    "",
    req.next ? `Prochain épisode : ${req.next}` : "",
    tags,
  ];
  return lines.filter((l, i) => l !== "" || (i > 0 && lines[i - 1] !== "")).join("\n").trim() + "\n";
}

// ---------- pipeline ----------
async function run(job: MiftahJob) {
  const req = job.request;
  const log = (l: string) => {
    job.log.push(l);
    saveJobs();
  };
  const step = (s: string, p: number) => {
    job.step = s;
    job.progress = p;
    saveJobs();
  };
  const rel = `${PUB_REL}/job-${job.id}`;
  const dir = path.join(PUBLIC_DIR, rel);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const credits: string[] = [];
  job.credits = credits;

  step("Verset et récitation", 0.04);
  const verse = await buildVerse(req, dir, rel, log);
  const verse2 = req.verse2 ? await buildVerse({ ...req, sourate: req.verse2.sourate, from: req.verse2.from, to: req.verse2.to }, dir, rel, log) : null;

  step("Voix off", 0.1);
  const segs: MiftahSegment[] = [];
  const arMap = await arabicMap(req.sourate);
  const say = async (text: string, name: string, key = "") => {
    const imp = key && req.imports[key] ? path.join(VOIX_DIR, path.basename(req.imports[key])) : "";
    if (imp && fs.existsSync(imp)) {
      log(`Voix importée pour « ${key} » : ${path.basename(imp)}`);
      const out = path.join(dir, name + ".mp3");
      await ffmpeg(["-i", imp, "-af", "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,loudnorm=I=-16:TP=-1.5", "-ac", "1", "-ar", "44100", "-b:a", "160k", out]);
      const d = (await mediaDuration(out)) ?? 3;
      return { file: out, durationS: d, words: spread(text, d) };
    }
    return speakMixed(text, req.voice, dir, name, arMap);
  };
  const relOf = (f: string) => `${rel}/${path.basename(f)}`;
  const voiced: { s: (typeof req.scenes)[number]; v: Awaited<ReturnType<typeof say>> }[] = [];
  for (let i = 0; i < req.scenes.length; i++) {
    voiced.push({ s: req.scenes[i], v: await say(req.scenes[i].text, `voix-${i + 1}`, `scene-${i + 1}`) });
    step(`Voix off (${i + 1}/${req.scenes.length})`, 0.1 + 0.2 * ((i + 1) / req.scenes.length));
  }
  const intro = req.verseIntro.trim() ? await say(req.verseIntro, "voix-verset", "verset") : null;
  const qv = await say(req.question, "voix-question", "question");
  const hv = await say(HADITH.spoken, "voix-hadith", "hadith");
  const nv = req.next.trim() ? await say(`Prochain épisode : ${req.next}.`, "voix-suite", "suite") : null;
  // Fin dite par le narrateur (Fabrice, 18/12/2026).
  const sv = await say("Vous voulez apprendre l'arabe et notre religion ? Retrouvez-nous sur miftahcoran.fr, lien dans la bio. C'est gratuit, et ça le restera. Tout ce que nous voulons, ce sont vos douas.", "voix-site", "site");

  step("Images NASA (domaine public)", 0.32);
  const visuals: MiftahVisual[] = [];
  for (let i = 0; i < req.scenes.length; i++) {
    visuals.push(await visualFor(dir, rel, `plan-${i + 1}`, req.scenes[i].clip ?? null, req.scenes[i].query || req.title, log, credits));
    step(`Images NASA (${i + 1}/${req.scenes.length})`, 0.32 + 0.2 * ((i + 1) / req.scenes.length));
  }
  // Plans sur les mots (fleurs, rivière, pluie…) : une vidéo par mot, calée sur le moment où la voix le dit.
  const norm = (w: string) => noAccent(w.toLowerCase()).replace(/[^a-z0-9]/g, "");
  const beatsOf: { startS: number; visual: MiftahVisual }[][] = [];
  for (let i = 0; i < req.scenes.length; i++) {
    const out: { startS: number; visual: MiftahVisual }[] = [];
    let from = 0;
    for (const [k, b] of req.scenes[i].beats.entries()) {
      const words = voiced[i].v.words;
      const key = norm(b.word.split(/\s+/)[0] ?? "");
      const idx = words.findIndex((w, j) => j >= from && key && norm(w.text).startsWith(key));
      if (idx < 0) {
        log(`scène ${i + 1} : mot « ${b.word} » absent du texte, plan ignoré`);
        continue;
      }
      from = idx + 1;
      out.push({ startS: Math.max(0, words[idx].start - 0.15), visual: await visualFor(dir, rel, `plan-${i + 1}-mot-${k + 1}`, b.clip, "", log, credits) });
    }
    beatsOf.push(out);
  }
  const vq = req.verseQuery.trim();
  const verseVisual = /^https?:\/\//.test(vq)
    ? await visualFor(dir, rel, "plan-verset", { url: vq, kind: "video" }, "", log, credits)
    : vq
      ? await visualFor(dir, rel, "plan-verset", null, vq, log, credits)
      : visuals[visuals.length - 1];
  const at = (k: number) => visuals[k % visuals.length];

  const court = req.format === "court";
  const verseSeg = (v: typeof verse, visual: MiftahVisual, onScreen = ""): MiftahSegment => ({
    kind: "verse", durationS: v.durationS, text: v.firstTr, onScreen, audio: null, audioParts: v.parts, words: [], visual,
    verseWords: v.words, translation: v.translation, ref: v.ref, reciter: RECITERS[req.reciter] ?? req.reciter,
  });
  if (court) {
    const v2q = req.verse2?.query.trim() ?? "";
    const v2Visual = /^https?:\/\//.test(v2q) ? await visualFor(dir, rel, "plan-verset-2", { url: v2q, kind: "video" }, "", log, credits) : visuals[visuals.length - 1];
    segs.push(verseSeg(verse, verseVisual, req.hook));
    voiced.forEach(({ s, v }, i) => segs.push({ kind: "scene", durationS: v.durationS + M_GAP, text: stripMarks(s.text), onScreen: s.onScreen || "", audio: relOf(v.file), words: v.words, visual: visuals[i], beats: beatsOf[i] }));
    if (verse2) segs.push(verseSeg(verse2, v2Visual));
    segs.push({ kind: "question", durationS: qv.durationS + 1.6, text: stripMarks(req.question), audio: relOf(qv.file), words: [], visual: at(1) });
    segs.push({ kind: "site", durationS: sv.durationS + 1.8, text: "Lien dans la bio · gratuit, et ça le restera", audio: relOf(sv.file), words: [], visual: at(0) });
  } else {
  // Couverture : première image de la vidéo (pour la caler comme couverture à la publication).
  segs.push({ kind: "cover", durationS: 1.4, text: "", audio: null, words: [], visual: visuals[0] });
  voiced.forEach(({ s, v }, i) => segs.push({ kind: "scene", durationS: v.durationS + M_GAP, text: stripMarks(s.text), onScreen: s.onScreen || "", audio: relOf(v.file), words: v.words, visual: visuals[i], beats: beatsOf[i] }));
  if (intro) segs.push({ kind: "scene", durationS: intro.durationS + M_GAP, text: stripMarks(req.verseIntro), onScreen: "", audio: relOf(intro.file), words: intro.words, visual: verseVisual });
  segs.push({
    kind: "verse",
    durationS: verse.durationS,
    text: verse.firstTr,
    audio: null,
    audioParts: verse.parts,
    words: [],
    visual: verseVisual,
    verseWords: verse.words,
    translation: verse.translation,
    ref: verse.ref,
    reciter: RECITERS[req.reciter] ?? req.reciter,
  });
  // Fin (règle de Fabrice, 16/12/2026) : le hadith du partage, puis la question, puis l'épisode suivant et le rideau. Jamais « partage » ni « j'aime » à l'écran.
  segs.push({ kind: "hadith", durationS: hv.durationS + 0.8, text: HADITH.text, onScreen: `« ${HADITH.text} »`, ref: HADITH.ref, audio: relOf(hv.file), words: [], visual: at(2) });
  segs.push({ kind: "question", durationS: qv.durationS + 1.6, text: stripMarks(req.question), audio: relOf(qv.file), words: [], visual: at(1) });
  if (nv) segs.push({ kind: "next", durationS: nv.durationS + 0.6, text: req.next, onScreen: req.next, audio: relOf(nv.file), words: [], visual: at(3) });
  segs.push({ kind: "site", durationS: sv.durationS + 1.8, text: "Lien dans la bio · gratuit, et ça le restera", audio: relOf(sv.file), words: [], visual: at(0) });
  }

  // Sons : boum à l'ouverture, nappe grave sous la narration, rien pendant le verset, boum sur la fin.
  // Plans plus courts que leur moitié de segment (verset long, par ex.) : la boucle sautait au début en pleine
  // récitation (« transitions ratées », Fabrice 19/12/2026). On en fait une boucle sans couture : la fin du plan
  // se fond dans son début, la reprise ne se voit plus.
  step("Boucles sans couture", 0.53);
  const looped = new Map<string, number>();
  for (const sg of segs) {
    for (const vis of [sg.visual, ...(sg.beats ?? []).map((b) => b.visual)]) {
      if (!vis?.video || !vis.videoDurationS) continue;
      const clipS = vis.videoDurationS - (vis.videoStartS ?? 0);
      if (clipS * 2 >= sg.durationS || clipS < 3) continue;
      const src = path.join(PUBLIC_DIR, vis.video);
      const outName = vis.video.replace(/\.mp4$/i, "") + "-boucle.mp4";
      if (!looped.has(outName)) {
        const X = Math.min(1.5, clipS / 4);
        const st = vis.videoStartS ?? 0;
        try {
          await ffmpeg(["-y", "-ss", String(st), "-i", src, "-ss", String(st), "-i", src, "-filter_complex",
            `[0:v]trim=start=${X},setpts=PTS-STARTPTS,fps=30,format=yuv420p[a];[1:v]trim=end=${X},setpts=PTS-STARTPTS,fps=30,format=yuv420p[b];[a][b]xfade=transition=fade:duration=${X}:offset=${(clipS - 2 * X).toFixed(3)}[v]`,
            "-map", "[v]", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p", path.join(PUBLIC_DIR, outName)]);
          looped.set(outName, clipS - X);
        } catch (e) {
          log(`boucle impossible pour ${vis.video} : ${(e as Error).message.slice(0, 120)}`);
          continue;
        }
      }
      vis.video = outName;
      vis.videoStartS = 0;
      vis.videoDurationS = looped.get(outName)!;
    }
  }
  step("Bruitages graves", 0.55);
  const starts: number[] = [];
  let t = 0;
  for (const s of segs) {
    starts.push(t);
    t += s.durationS;
  }
  const vi = segs.findIndex((s) => s.kind === "verse");
  const fond = await pickFond(req, dir, t, log);
  job.fondUsed = fond.label;
  log(`fond sonore : ${fond.label}`);
  const snd = await makeSounds(dir, rel, t, fond.file);
  // Plus de « boum » sourd au début ni à la fin (Fabrice, 18/12/2026) : seulement des bruitages qui vont avec l'image.
  void snd.boom;
  const sounds: MiftahSound[] = [];
  req.scenes.forEach((sc, i) => {
    if (!sc.sfx) return;
    const f = path.join(PUBLIC_DIR, "miftah-sfx", path.basename(sc.sfx));
    if (!fs.existsSync(f)) return log(`bruitage introuvable : ${sc.sfx}`);
    const k = court ? i + 1 : i + 1; // segment 0 = couverture (long) ou verset d'ouverture (court)
    sounds.push({ file: `miftah-sfx/${path.basename(sc.sfx)}`, startS: starts[k], durationS: Math.max(1, segs[k].durationS), volume: sc.sfxVolume, fadeS: 0.6 });
  });
  if (fond.label !== "aucun") {
    const v = fond.file ? fond.volume : 0.22;
    // UNE seule piste du début à la fin (Fabrice, 19/12/2026) : avant, le fond repartait du début après chaque
    // verset et coupait net (« transitions ratées »). Maintenant il continue et s'efface en douceur sous chaque
    // verset récité (rien sous le verset), puis revient.
    const quiet = segs.map((sg, k) => ({ sg, k })).filter(({ sg }) => sg.kind === "verse" || sg.kind === "cover").map(({ k }) => [starts[k], starts[k] + segs[k].durationS]);
    const R = 1.2;
    const gain = quiet.length ? quiet.map(([a, b]) => `(1-clip(min((t-${(a - R).toFixed(2)})/${R},(${(b + R).toFixed(2)}-t)/${R}),0,1))`).join("*") : "1";
    const bed = path.join(dir, "fond-continu.wav");
    await ffmpeg(["-y", "-i", path.join(dir, "nappe.wav"), "-af", `volume='${gain}':eval=frame,afade=t=in:d=1.5,afade=t=out:st=${Math.max(0, t - 2.5).toFixed(2)}:d=2.5`, "-t", t.toFixed(2), "-ar", "44100", "-ac", "2", bed]);
    sounds.push({ file: `${rel}/fond-continu.wav`, startS: 0, durationS: t, volume: v, fadeS: 0.05 });
    void vi;
  }

  const props: MiftahProps = { series: req.series, episode: req.episode, title: req.title, subtitle: req.subtitle, site: "miftahcoran.fr", palette: req.palette, segments: segs, sounds };
  fs.writeFileSync(path.join(dir, "props.json"), JSON.stringify(props, null, 1));

  step("Rendu de la vidéo", 0.6);
  const serveUrl = await getBundle(log);
  // Le bundle Remotion copie le dossier public au moment où il est créé : on y ajoute les fichiers de ce rendu.
  if (!/^https?:/.test(serveUrl)) {
    try {
      fs.cpSync(dir, path.join(serveUrl, "public", rel), { recursive: true });
    } catch (e) {
      log("copie vers le bundle : " + (e as Error).message);
    }
  }
  const browserExecutable = process.env.REMOTION_BROWSER_EXECUTABLE || undefined;
  const composition = await selectComposition({ serveUrl, id: "Miftah", inputProps: props, browserExecutable });
  fs.mkdirSync(RENDERS_DIR, { recursive: true });
  const base = `miftah-${slug(req.series)}-ep${req.episode}-${slug(req.title)}-${job.id}`;
  const out = path.join(RENDERS_DIR, base + ".mp4");
  const tmp = path.join(RENDERS_DIR, base + ".tmp.mp4");
  await renderMedia({
    composition,
    serveUrl,
    codec: "h264",
    // Netteté (Fabrice, 17/12/2026 : « la qualité des images n'est pas terrible ») : images intermédiaires JPEG à 95, crf 17.
    crf: 17,
    jpegQuality: 95,
    outputLocation: tmp,
    inputProps: props,
    browserExecutable,
    chromiumOptions: { gl: "angle" },
    // Plusieurs vidéos à l'écran (plans sur les mots) : on borne la mémoire des images extraites.
    offthreadVideoCacheSizeInBytes: Number(process.env.MIFTAH_VIDEO_CACHE_MB || 700) * 1024 * 1024,
    concurrency: process.env.REMOTION_CONCURRENCY ? Number(process.env.REMOTION_CONCURRENCY) : undefined,
    onProgress: ({ progress }) => {
      const p = 0.6 + progress * 0.36;
      if (p - job.progress > 0.02) step(`Rendu de la vidéo (${Math.round(progress * 100)} %)`, p);
    },
  });
  fs.renameSync(tmp, out);
  const coverFile = path.join(RENDERS_DIR, base + "-couverture.png");
  // Image de couverture à chaque vidéo (Fabrice, 18/12/2026) : en format court la vidéo commence sur le verset,
  // on fabrique donc une vraie couverture (titre de la série, épisode, sujet) à part.
  if (court) {
    const coverSeg = { kind: "cover" as const, durationS: 2, text: "", audio: null, words: [], visual: verseVisual };
    const cp: MiftahProps = { ...props, segments: [coverSeg, ...props.segments], sounds: [] };
    const cc = await selectComposition({ serveUrl, id: "Miftah", inputProps: cp, browserExecutable });
    await renderStill({ composition: cc, serveUrl, inputProps: cp, frame: 20, output: coverFile, browserExecutable, chromiumOptions: { gl: "angle" } });
  } else await renderStill({ composition, serveUrl, inputProps: props, frame: 20, output: coverFile, browserExecutable, chromiumOptions: { gl: "angle" } });
  job.video = path.basename(out);
  job.cover = path.basename(coverFile);
  const reciterName = RECITERS[req.reciter] ?? req.reciter;
  job.description = description(req, verse.ref, verse.firstTr, reciterName, "tiktok");

  // Rangement dans le dossier Miftâh du PC (MIFTAH_DIR, ex. E:\pro\10_Miftah) s'il existe.
  const root = MIFTAH_DIR;
  if (root && fs.existsSync(root)) {
    step("Rangement dans le dossier Miftâh", 0.98);
    const ep = `ep${String(req.episode).padStart(2, "0")}-${slug(req.title).toLowerCase()}`;
    const serie = slug(req.series);
    for (const net of ["TikTok", "Instagram", "YouTube"] as const) {
      const d = path.join(root, "vidéo", net, serie, ep);
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, "description.txt"), description(req, verse.ref, verse.firstTr, reciterName, net.toLowerCase() as "tiktok"));
      if (net === "TikTok") {
        fs.copyFileSync(out, path.join(d, `${ep}.mp4`));
        fs.copyFileSync(coverFile, path.join(d, `${ep}-couverture.png`));
        fs.writeFileSync(path.join(d, "sources-images.txt"), credits.join("\n") + "\n");
        job.exportedTo = d;
      }
    }
    log(`rangé dans ${job.exportedTo}`);
  }
  step("Terminé", 1);
  job.status = "terminé";
  saveJobs();
  miftahEvents.emit("done", job);
}

let running = false;
async function pump() {
  if (running) return;
  const job = jobs.find((j) => j.status === "attente");
  if (!job) return;
  running = true;
  job.status = "en cours";
  try {
    await run(job);
  } catch (e) {
    job.status = "erreur";
    job.error = (e as Error).message;
    job.log.push("erreur : " + ((e as Error).stack ?? (e as Error).message));
  }
  saveJobs();
  running = false;
  void pump();
}

// ---------- brouillon écrit par Claude (à relire et vérifier) ----------
const DraftSchema = z.object({
  title: z.string(),
  subtitle: z.string(),
  scenes: z.array(z.object({ text: z.string(), onScreen: z.string(), query: z.string().describe("Requête en anglais pour la photothèque NASA, sans personne ni animal") })).min(4).max(9),
  verseIntro: z.string(),
  verseQuery: z.string(),
  question: z.string(),
  next: z.string(),
  sources: z.array(z.string()).describe("Sources vérifiables des faits cités (titre et adresse)"),
  warnings: z.string().describe("Ce qui reste à vérifier ou les avis divergents à présenter"),
});
const DRAFT_SYSTEM = `Tu écris le texte d'une vidéo courte (60 à 120 s) pour Miftâh, une appli gratuite pour apprendre l'arabe du Coran.
La voix est calme, sage et rassurante : phrases courtes, simples, chaleureuses, en français de France. Elle parle à tout le monde : jamais « mon enfant », « mon petit » ni aucune apostrophe de ce genre.
Règles absolues :
- Ne jamais inventer : chaque fait scientifique doit être exact, connu, et listé dans sources avec une source vérifiable. Si tu n'es pas sûr, ne le dis pas.
- Sujet « miracle scientifique » ou discuté : présenter les avis sans trancher (certains savants y voient..., d'autres rappellent que...).
- Ne jamais citer le Coran de mémoire dans la narration : le verset sera récité et traduit à part (traduction Muhammad Hamidullah).
- Aucun tiret long, aucune formule creuse, aucune mention d'une IA.
- Uniquement des vidéos, jamais d'images fixes. Les requêtes sont pour les vidéos NASA : paysages, Terre vue de l'espace, planètes, nuages, mer, montagnes. Jamais de personne ni d'animal.
- La question finale n'est ni difficile ni bête : elle fait réfléchir et donne envie de commenter.
- 5 à 7 scènes, chacune 1 à 3 phrases. verseIntro annonce le verset en une phrase.`;

async function draft(input: { subject: string; series: string; episode: number; sourate: number; from: number; to: number; next?: string }) {
  const sura = await getJson<SuraJson>(`${SITE}/s/${pad3(input.sourate)}.json`, `s-${pad3(input.sourate)}.json`);
  const tr = await getJson<[string, string][]>(`${SITE}/tr/${pad3(input.sourate)}.json`, `tr-hamidullah-${pad3(input.sourate)}.json`);
  const vt = [];
  for (let a = input.from; a <= Math.max(input.from, input.to); a++) vt.push(`${a}. ${(tr[a - 1]?.[0] ?? "").replace(/\[\d+\]/g, "")}`);
  const workspace = process.env.ANTHROPIC_WORKSPACE_ID;
  const client = new Anthropic(workspace ? { defaultHeaders: { "anthropic-workspace-id": workspace } } : {});
  const r = await client.messages.parse({
    model: process.env.NICHE_MODEL || "claude-opus-5-5",
    max_tokens: 8000,
    thinking: { type: "adaptive" },
    system: DRAFT_SYSTEM,
    messages: [
      {
        role: "user",
        content: `Série : ${input.series}, épisode ${input.episode}.\nSujet : ${input.subject}\nVerset : ${sura.n} ${input.sourate}:${input.from}-${input.to}\nTraduction Muhammad Hamidullah :\n${vt.join("\n")}\n${input.next ? "Épisode suivant prévu : " + input.next : ""}`,
      },
    ],
    output_config: { effort: "high", format: zodOutputFormat(DraftSchema) },
  });
  if (!r.parsed_output) throw new Error("Réponse du modèle illisible");
  return r.parsed_output;
}

// ---------- routes ----------
export function registerMiftah(app: Express) {
  app.get("/api/miftah/presets", async (_req, res) => {
    res.json({ voices: { ...VOICES, ...Object.fromEntries(listModeles().map((m) => [`labo:${m.id}`, `Ma voix : ${m.name}`])) }, reciters: RECITERS, hadith: HADITH, rubberband: await hasRubberband(), piper: Boolean(process.env.PIPER_MODEL), miftahDir: MIFTAH_DIR || null, claude: Boolean(process.env.ANTHROPIC_API_KEY) });
  });
  app.get("/api/miftah/sourate/:n", async (req, res) => {
    try {
      res.json(await suraInfo(Number(req.params.n)));
    } catch (e) {
      res.status(502).json({ error: (e as Error).message });
    }
  });
  app.get("/api/miftah/nasa", async (req, res) => {
    try {
      const q = String(req.query.q || "");
      const kind = req.query.kind === "image" ? "image" : "video";
      res.json(await nasaSearch(q, kind));
    } catch (e) {
      res.status(502).json({ error: (e as Error).message });
    }
  });
  app.post("/api/miftah/voice-test", async (req, res) => {
    try {
      const text = String(req.body?.text || "Regarde le ciel cette nuit : chaque étoile est un signe. Prends le temps d'y réfléchir.").slice(0, 600);
      const voice = (String(req.body?.voice || "naturelle") as MiftahVoice) in VOICES ? (String(req.body?.voice || "naturelle") as MiftahVoice) : "naturelle";
      const dir = path.join(PUB, "essais");
      const name = `essai-${voice}-${Date.now()}`;
      const r = await speakMixed(text, voice, dir, name, await arabicMap(Number(req.body?.sourate) || undefined));
      res.json({ url: `/public/${PUB_REL}/essais/${path.basename(r.file)}`, durationS: r.durationS });
    } catch (e) {
      res.status(500).json({ error: (e as Error).message });
    }
  });
  app.post("/api/miftah/draft", async (req, res) => {
    try {
      if (!process.env.ANTHROPIC_API_KEY) return res.status(400).json({ error: "Il faut la clé ANTHROPIC_API_KEY dans E:\\REHOOK\\.env pour écrire un brouillon." });
      const b = req.body ?? {};
      res.json(await draft({ subject: String(b.subject || ""), series: String(b.series || "Science et Coran"), episode: Number(b.episode || 1), sourate: Number(b.sourate), from: Number(b.from), to: Number(b.to || b.from), next: String(b.next || "") }));
    } catch (e) {
      res.status(500).json({ error: (e as Error).message });
    }
  });
  app.get("/api/miftah/jobs", (_req, res) => res.json(jobs));
  app.post("/api/miftah/render", (req, res) => {
    const parsed = MiftahRequest.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map((i) => `${i.path.join(".")} : ${i.message}`).join(" ; ") });
    const img = parsed.data.scenes.findIndex((x) => x.clip?.kind === "image" || (!x.clip && !x.query.trim()) || x.beats.some((b) => b.clip.kind === "image"));
    if (img >= 0) return res.status(400).json({ error: `Scène ${img + 1} : il faut une vidéo (choisie ou une recherche). Les images fixes ne sont pas acceptées.` });
    if (/^https?:\/\/.*\/image\//.test(parsed.data.verseQuery)) return res.status(400).json({ error: "Plan du verset : il faut une vidéo, pas une image fixe." });
    const id = (jobs.reduce((m, j) => Math.max(m, j.id), 0) || 0) + 1;
    const job: MiftahJob = { id, createdAt: Date.now(), status: "attente", step: "En attente", progress: 0, log: [], request: parsed.data };
    jobs.unshift(job);
    saveJobs();
    void pump();
    res.json(job);
  });
  app.get("/api/miftah/commons", async (req, res) => {
    try {
      res.json({ hits: await libresSearch(String(req.query.q || "")), stock: { pexels: !!process.env.PEXELS_API_KEY, pixabay: !!process.env.PIXABAY_API_KEY } });
    } catch (e) {
      res.status(502).json({ error: (e as Error).message });
    }
  });
  // Fonds sonores sans musique : liste, import, et récitations possibles en fond.
  app.get("/api/miftah/fonds", (_req, res) => {
    res.json({ files: listFonds().map(({ name, url }) => ({ name, url })), reciters: RECITERS });
  });
  app.post("/api/miftah/fonds", express.raw({ type: () => true, limit: "300mb" }), (req, res) => {
    const base = String(req.query.name || "fond.mp3").normalize("NFC").replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(-120);
    if (!/\.(wav|mp3|m4a|ogg|opus|webm|aac|flac)$/i.test(base)) return res.status(400).json({ error: "Format audio attendu (mp3, wav, m4a, ogg…)" });
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: "Fichier vide" });
    fs.mkdirSync(FONDS_DIR, { recursive: true });
    let name = base;
    for (let k = 2; fs.existsSync(path.join(FONDS_DIR, name)); k++) name = base.replace(/(\.[^.]+)$/, ` (${k})$1`);
    fs.writeFileSync(path.join(FONDS_DIR, name), req.body);
    res.json({ name });
  });
  // Mes vidéos : clips préparés ou importés (domaine public ou tournés par Fabrice), réutilisables dans toutes les scènes.
  app.get("/api/miftah/clips", async (_req, res) => {
    fs.mkdirSync(CLIPS_DIR, { recursive: true });
    const files = fs.readdirSync(CLIPS_DIR).filter((f) => /\.(mp4|mov|webm|m4v)$/i.test(f) && !f.includes(".tmp."));
    const meta = (f: string) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(CLIPS_DIR, f + ".json"), "utf8")) as { title?: string; source?: string };
      } catch {
        return {};
      }
    };
    res.json({ files: files.map((f) => ({ name: f, url: `/public/miftah-clips/${encodeURIComponent(f)}`, ...meta(f) })) });
  });
  app.post("/api/miftah/clips", express.raw({ type: () => true, limit: "1gb" }), (req, res) => {
    const base = String(req.query.name || "clip.mp4").normalize("NFC").replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(-120);
    if (!/\.(mp4|mov|webm|m4v)$/i.test(base)) return res.status(400).json({ error: "Format vidéo attendu (mp4, mov, webm)" });
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: "Fichier vide" });
    fs.mkdirSync(CLIPS_DIR, { recursive: true });
    let name = base;
    for (let k = 2; fs.existsSync(path.join(CLIPS_DIR, name)); k++) name = base.replace(/(\.[^.]+)$/, ` (${k})$1`);
    fs.writeFileSync(path.join(CLIPS_DIR, name), req.body);
    const source = String(req.query.source || "").slice(0, 300);
    fs.writeFileSync(path.join(CLIPS_DIR, name + ".json"), JSON.stringify({ title: name, source: source || "Vidéo importée" }));
    res.json({ name, url: `/public/miftah-clips/${encodeURIComponent(name)}` });
  });
  // Voix importées : un fichier audio par passage (ton enregistrement, ou une voix faite ailleurs).
  app.get("/api/miftah/voix", (_req, res) => {
    fs.mkdirSync(VOIX_DIR, { recursive: true });
    const files = fs.readdirSync(VOIX_DIR).filter((f) => /\.(mp3|wav|m4a|ogg|opus|webm|aac|flac)$/i.test(f));
    res.json({ files: files.map((f) => ({ name: f, url: `/public/miftah-voix/${encodeURIComponent(f)}`, size: fs.statSync(path.join(VOIX_DIR, f)).size })) });
  });
  app.post("/api/miftah/voix", express.raw({ type: () => true, limit: "200mb" }), (req, res) => {
    const base = String(req.query.name || "voix.mp3").normalize("NFC").replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(-120);
    if (!/\.(mp3|wav|m4a|ogg|opus|webm|aac|flac)$/i.test(base)) return res.status(400).json({ error: "Format audio attendu (mp3, wav, m4a, ogg, webm…)" });
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: "Fichier vide" });
    fs.mkdirSync(VOIX_DIR, { recursive: true });
    let name = base;
    for (let k = 2; fs.existsSync(path.join(VOIX_DIR, name)); k++) name = base.replace(/(\.[^.]+)$/, ` (${k})$1`);
    fs.writeFileSync(path.join(VOIX_DIR, name), req.body);
    res.json({ name, url: `/public/miftah-voix/${encodeURIComponent(name)}` });
  });
  app.delete("/api/miftah/voix/:name", (req, res) => {
    const f = path.join(VOIX_DIR, path.basename(req.params.name));
    if (!fs.existsSync(f)) return res.status(404).json({ error: "introuvable" });
    fs.rmSync(f);
    res.json({ ok: true });
  });
  app.delete("/api/miftah/jobs/:id", (req, res) => {
    const id = Number(req.params.id);
    const j = jobs.find((x) => x.id === id);
    if (!j) return res.status(404).json({ error: "introuvable" });
    if (j.status === "en cours") return res.status(409).json({ error: "rendu en cours" });
    jobs = jobs.filter((x) => x.id !== id);
    fs.rmSync(path.join(PUB, `job-${id}`), { recursive: true, force: true });
    saveJobs();
    res.json({ ok: true });
  });
}
