// Labo des voix (Fabrice, 18/12/2026 : « un outil comme ElevenLabs dans Rehook »).
// On importe (ou on enregistre) des échantillons de voix ; Rehook s'en sert pour dire n'importe quel texte
// avec cette voix (clonage Chatterbox, sur le PC, sans clé ni abonnement), ou pour changer la voix
// d'un enregistrement. Les voix de base (Edge) restent disponibles, avec vitesse et hauteur réglables.
// Chaque création est rangée dans data/public/miftah-voix : elle sert tout de suite dans le studio Miftâh.
import type { Express } from "express";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { DATA_DIR, PUBLIC_DIR, ROOT } from "../paths.js";
import { ffmpeg, mediaDuration } from "../media.js";
import { MUSIC_DIR } from "../montage.js";

export const MODELES_DIR = path.join(DATA_DIR, "voix", "modeles");
export const CREATIONS_DIR = path.join(PUBLIC_DIR, "miftah-voix");
/** Moteur Python (Chatterbox) : VOIX_ENV_DIR dans .env pour l'installer sur un autre disque (il pèse plusieurs Go). */
export const ENV_DIR = process.env.VOIX_ENV_DIR || path.join(DATA_DIR, "voix-env");

/** Tout ce que le moteur télécharge (pip, modèles, fichiers temporaires) reste sur le même disque que lui, jamais sur C: ni E:. */
function engineEnv(): Record<string, string> {
  const d = (n: string) => {
    const p = path.join(ENV_DIR, n);
    fs.mkdirSync(p, { recursive: true });
    return p;
  };
  const tmp = d("tmp");
  return { HF_HOME: d("modeles-hf"), TORCH_HOME: d("torch"), PIP_CACHE_DIR: d("pip-cache"), TMP: tmp, TEMP: tmp, TMPDIR: tmp };
}
const SCRIPT = path.join(ROOT, "tools", "voix-clone.py");
const WIN = process.platform === "win32";

export type Modele = { id: string; name: string; createdAt: number; durationS: number; sample: string };
export type VoixJob = { id: number; kind: "creation" | "conversion" | "installation" | "modele"; modele?: Modele; status: "en cours" | "terminé" | "erreur"; progress: number; step: string; log: string[]; result?: { name: string; url: string; durationS: number }; error?: string; createdAt: number };

/** Voix de base, sans échantillon : voix Edge (gratuites, immédiates). */
export const BASE_VOICES: Record<string, { label: string; v: string }> = {
  "base:remy": { label: "Rémy (homme, naturel)", v: "fr-FR-RemyMultilingualNeural" },
  "base:henri": { label: "Henri (homme, posé)", v: "fr-FR-HenriNeural" },
  "base:vivienne": { label: "Vivienne (femme, naturelle)", v: "fr-FR-VivienneMultilingualNeural" },
  "base:denise": { label: "Denise (femme)", v: "fr-FR-DeniseNeural" },
  "base:hamed": { label: "Hamed (arabe, homme)", v: "ar-SA-HamedNeural" },
  "base:zariyah": { label: "Zariyah (arabe, femme)", v: "ar-SA-ZariyahNeural" },
};

const slug = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "voix";
const jobs: VoixJob[] = [];
let nextId = 1;
const newJob = (kind: VoixJob["kind"], step: string): VoixJob => {
  const j: VoixJob = { id: nextId++, kind, status: "en cours", progress: 0, step, log: [], createdAt: Date.now() };
  jobs.unshift(j);
  jobs.splice(30);
  return j;
};
const log = (j: VoixJob, l: string) => {
  j.log.push(l);
  j.log.splice(0, Math.max(0, j.log.length - 60));
};

// ---------- moteur ----------
/** Python du moteur : celui de l'environnement installé par Rehook, sinon VOIX_PYTHON, sinon rien. */
export function enginePython(): string | null {
  const own = WIN ? path.join(ENV_DIR, "Scripts", "python.exe") : path.join(ENV_DIR, "bin", "python");
  if (fs.existsSync(own) && fs.existsSync(path.join(ENV_DIR, ".pret"))) return own;
  if (process.env.VOIX_PYTHON && fs.existsSync(process.env.VOIX_PYTHON)) return process.env.VOIX_PYTHON;
  return null;
}
let installing: VoixJob | null = null;

function run(cmd: string, args: string[], j: VoixJob, onLine?: (l: string) => void, timeoutMs = 3 * 3600_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd: ROOT, windowsHide: true, env: { ...process.env, ...engineEnv(), PYTHONIOENCODING: "utf-8", PYTHONUNBUFFERED: "1" } });
    let tail = "";
    const t = setTimeout(() => p.kill(), timeoutMs);
    const eat = (d: Buffer) => {
      for (const l of d.toString().split(/\r?\n/)) {
        if (!l.trim()) continue;
        tail = (tail + "\n" + l).slice(-1500);
        onLine?.(l);
        if (!/^PROGRESS /.test(l)) log(j, l.slice(0, 300));
      }
    };
    p.stdout.on("data", eat);
    p.stderr.on("data", eat);
    p.on("error", (e) => {
      clearTimeout(t);
      reject(e);
    });
    p.on("close", (code) => {
      clearTimeout(t);
      code === 0 ? resolve() : reject(new Error(`arrêt (code ${code}) : ${tail.split("\n").filter(Boolean).slice(-3).join(" / ")}`));
    });
  });
}

async function findSystemPython(): Promise<string | null> {
  for (const c of WIN ? ["py", "python"] : ["python3", "python"]) {
    const ok = await new Promise<boolean>((r) => {
      const p = spawn(c, c === "py" ? ["-3", "--version"] : ["--version"], { windowsHide: true });
      p.on("error", () => r(false));
      p.on("close", (code) => r(code === 0));
    });
    if (ok) return c;
  }
  return null;
}

async function install(j: VoixJob) {
  try {
    const py = await findSystemPython();
    if (!py) throw new Error("Python n'est pas installé sur ce PC. Installe Python 3.11 depuis python.org (case « Add python.exe to PATH » cochée), puis recommence.");
    j.step = "Création de l'environnement du moteur";
    fs.mkdirSync(ENV_DIR, { recursive: true });
    await run(py, [...(py === "py" ? ["-3"] : []), "-m", "venv", ENV_DIR], j);
    const vpy = WIN ? path.join(ENV_DIR, "Scripts", "python.exe") : path.join(ENV_DIR, "bin", "python");
    j.progress = 0.1;
    j.step = "Téléchargement du moteur de voix (plusieurs Go, ça peut prendre 10 à 30 min)";
    await run(vpy, ["-m", "pip", "install", "--upgrade", "pip"], j);
    j.progress = 0.2;
    await run(vpy, ["-m", "pip", "install", "chatterbox-tts"], j, (l) => {
      if (/^Collecting|^Downloading|^Installing/.test(l)) j.progress = Math.min(0.85, j.progress + 0.01);
    });
    j.progress = 0.9;
    j.step = "Vérification";
    await run(vpy, ["-c", "import chatterbox, torchaudio; print('moteur prêt')"], j);
    fs.writeFileSync(path.join(ENV_DIR, ".pret"), new Date().toISOString());
    j.progress = 1;
    j.status = "terminé";
    j.step = "Moteur de voix installé";
  } catch (e) {
    j.status = "erreur";
    j.error = (e as Error).message;
  } finally {
    installing = null;
  }
}

// ---------- modèles (échantillons) ----------
export function listModeles(): Modele[] {
  if (!fs.existsSync(MODELES_DIR)) return [];
  return fs
    .readdirSync(MODELES_DIR)
    .map((id) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(MODELES_DIR, id, "meta.json"), "utf8")) as Modele;
      } catch {
        return null;
      }
    })
    .filter((m): m is Modele => Boolean(m))
    .sort((a, b) => b.createdAt - a.createdAt);
}
export const modeleRef = (id: string) => path.join(MODELES_DIR, path.basename(id), "ref.wav");

async function addModele(name: string, buf: Buffer): Promise<Modele> {
  let id = slug(name);
  for (let k = 2; fs.existsSync(path.join(MODELES_DIR, id)); k++) id = `${slug(name)}-${k}`;
  const dir = path.join(MODELES_DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  const raw = path.join(dir, "brut");
  fs.writeFileSync(raw, buf);
  // Échantillon propre : mono, silences du début et de la fin coupés, 25 s au plus, volume égalisé.
  await ffmpeg(["-y", "-i", raw, "-af", "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,loudnorm=I=-18:TP=-1.5", "-t", "25", "-ac", "1", "-ar", "24000", path.join(dir, "ref.wav")]);
  fs.rmSync(raw, { force: true });
  const durationS = (await mediaDuration(path.join(dir, "ref.wav"))) ?? 0;
  if (durationS < 3) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw new Error("Échantillon trop court : il faut au moins 5 secondes de voix (idéal : 10 à 20 s, une seule personne, sans musique).");
  }
  const m: Modele = { id, name: name.trim() || id, createdAt: Date.now(), durationS, sample: `/api/voix/modeles/${id}/echantillon` };
  fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(m, null, 1));
  return m;
}

/**
 * Nouvelle voix à partir d'un son quelconque (documentaire, piste détachée dans le Montage) :
 * on prend le passage choisi (40 s au plus), on retire la musique et les bruits derrière la voix
 * (Demucs, installé dans le moteur au premier usage), puis on en fait un échantillon de voix.
 */
const ISOLER = path.join(ROOT, "tools", "voix-isoler.py");
async function ensureDemucs(py: string, j: VoixJob) {
  try {
    await run(py, ["-c", "import demucs, soundfile"], j);
  } catch {
    j.step = "Installation de l'outil qui sépare la voix de la musique (une seule fois)";
    await run(py, ["-m", "pip", "install", "demucs", "soundfile"], j);
  }
}
export async function modeleDepuisSon(src: string, name: string, o: { debut: number; fin: number; isoler: boolean }, j: VoixJob): Promise<Modele> {
  const tmp = path.join(ENV_DIR, "tmp");
  fs.mkdirSync(tmp, { recursive: true });
  const cut = path.join(tmp, `voix-${j.id}-passage.wav`);
  const voc = path.join(tmp, `voix-${j.id}-voix.wav`);
  try {
    const debut = Math.max(0, o.debut || 0);
    const len = o.fin > debut ? Math.min(40, o.fin - debut) : 40;
    j.step = "Découpe du passage";
    j.progress = 0.05;
    await ffmpeg(["-y", "-ss", String(debut), "-i", src, "-t", String(len), "-vn", "-ac", "2", "-ar", "44100", cut]);
    let use = cut;
    if (o.isoler) {
      const py = enginePython();
      if (!py) throw new Error("Pour garder seulement la voix, il faut le moteur de voix : onglet Voix, bouton « Installer le moteur de voix ».");
      await ensureDemucs(py, j);
      j.step = "Séparation de la voix et de la musique";
      j.progress = 0.15;
      await run(py, [ISOLER, cut, voc], j, (l) => {
        const m = /^PROGRESS (\d+)\/(\d+)/.exec(l);
        if (m) j.progress = 0.15 + 0.75 * (Number(m[1]) / Math.max(1, Number(m[2])));
      });
      use = voc;
    }
    j.step = "Préparation de l'échantillon";
    j.progress = 0.95;
    const m = await addModele(name, fs.readFileSync(use));
    j.modele = m;
    j.progress = 1;
    j.status = "terminé";
    j.step = `Voix « ${m.name} » ajoutée`;
    return m;
  } finally {
    fs.rmSync(cut, { force: true });
    fs.rmSync(voc, { force: true });
  }
}

// ---------- créations ----------
type Reglages = { vitesse: number; hauteur: number; expressivite: number; cfg?: number };
/** Vitesse (0,7 à 1,4) et hauteur (en demi-tons, -6 à +6) sans changer le reste de la voix. */
function postFilter(r: Reglages): string {
  const f: string[] = ["aresample=24000"];
  if (Math.abs(r.hauteur) > 0.01) {
    const k = Math.pow(2, r.hauteur / 12);
    f.push(`asetrate=24000*${k.toFixed(5)}`, `aresample=24000`, `atempo=${(1 / k).toFixed(5)}`);
  }
  if (Math.abs(r.vitesse - 1) > 0.01) f.push(`atempo=${Math.min(2, Math.max(0.5, r.vitesse)).toFixed(3)}`);
  f.push("loudnorm=I=-16:TP=-1.5");
  return f.join(",");
}

async function edgeSay(text: string, voice: string, out: string) {
  const { MsEdgeTTS, OUTPUT_FORMAT } = await import("msedge-tts");
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
  const dir = out + "-dir";
  fs.mkdirSync(dir, { recursive: true });
  const safe = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const r = await tts.toFile(dir, safe);
  tts.close();
  fs.copyFileSync(r.audioFilePath, out);
  fs.rmSync(dir, { recursive: true, force: true });
}

function outName(nom: string, text: string): string {
  const base = slug(nom || text.split(/\s+/).slice(0, 6).join(" "));
  let n = `${base}.mp3`;
  for (let k = 2; fs.existsSync(path.join(CREATIONS_DIR, n)); k++) n = `${base}-${k}.mp3`;
  return n;
}

async function finish(j: VoixJob, wav: string, nom: string, meta: Record<string, unknown>, r: Reglages) {
  fs.mkdirSync(CREATIONS_DIR, { recursive: true });
  const name = outName(nom, String(meta.text ?? nom ?? "voix"));
  const out = path.join(CREATIONS_DIR, name);
  await ffmpeg(["-y", "-i", wav, "-af", postFilter(r), "-ac", "1", "-ar", "44100", "-b:a", "160k", out]);
  fs.rmSync(wav, { force: true });
  const durationS = (await mediaDuration(out)) ?? 0;
  fs.writeFileSync(out + ".json", JSON.stringify({ ...meta, ...r, createdAt: Date.now() }, null, 1));
  j.result = { name, url: `/public/miftah-voix/${encodeURIComponent(name)}`, durationS };
  j.progress = 1;
  j.status = "terminé";
  j.step = "Prêt";
}

/** Dire un texte avec une voix (modèle cloné ou voix de base) : utilisé par le labo et par le studio Miftâh. */
export async function sayWithVoice(text: string, voix: string, lang: string, r: Reglages, wavOut: string, j?: VoixJob): Promise<void> {
  if (voix.startsWith("base:")) {
    const b = BASE_VOICES[voix] ?? BASE_VOICES["base:remy"];
    await edgeSay(text, b.v, wavOut + ".mp3");
    await ffmpeg(["-y", "-i", wavOut + ".mp3", "-ac", "1", "-ar", "24000", wavOut]);
    fs.rmSync(wavOut + ".mp3", { force: true });
    return;
  }
  const py = enginePython();
  if (!py) throw new Error("Le moteur de voix n'est pas installé : onglet Voix, bouton « Installer le moteur de voix ».");
  const ref = modeleRef(voix);
  if (!fs.existsSync(ref)) throw new Error(`Voix introuvable : ${voix}`);
  const reqFile = wavOut + ".json";
  fs.writeFileSync(reqFile, JSON.stringify({ mode: "tts", ref, text, lang, out: wavOut, exaggeration: r.expressivite, cfg: r.cfg ?? 0.5, temperature: 0.7, seed: 1234 }));
  const jj = j ?? newJob("creation", "Voix");
  await run(py, [SCRIPT, reqFile], jj, (l) => {
    const m = /^PROGRESS (\d+)\/(\d+)/.exec(l);
    if (m && j) {
      j.progress = 0.1 + 0.85 * (Number(m[1]) / Math.max(1, Number(m[2])));
      j.step = `Phrase ${Math.min(Number(m[1]) + 1, Number(m[2]))} sur ${m[2]}`;
    }
  });
  fs.rmSync(reqFile, { force: true });
}

/** Pour le studio Miftâh : un passage dit avec une voix du labo, en mp3 normalisé. */
export async function voixPourMiftah(text: string, voix: string, out: string): Promise<void> {
  const wav = out + ".labo.wav";
  // Voix du Labo dans Miftâh (Fabrice, 18/12/2026) : la voix telle quelle (cfg 0,5, vitesse normale, c'était « mieux »),
  // ton naturel, pas joyeux (expression 0,35, Fabrice 19/12/2026), « .fr » épelé lettre par lettre,
  // mais nette : souffle retiré entre et derrière les mots (bruit de fond passé d'environ -52 dB à -79 dB au test).
  const vit = Math.min(1, Math.max(0.7, Number(process.env.MIFTAH_LABO_VITESSE) || 1));
  await sayWithVoice(text, voix, /[\u0600-\u06FF]/.test(text) && !/[a-zà-ÿ]/i.test(text) ? "ar" : "fr", { vitesse: 1, hauteur: 0, expressivite: Number(process.env.MIFTAH_LABO_EXPRESSION) || 0.35, cfg: 0.5 }, wav);
  const tempo = vit < 0.999 ? `,atempo=${vit.toFixed(3)}` : "";
  await ffmpeg(["-y", "-i", wav, "-af", `highpass=f=80,lowpass=f=11000,afftdn=nf=-25:tn=1:nr=14,agate=threshold=0.012:ratio=4:attack=5:release=120${tempo},loudnorm=I=-16:TP=-1.5`, "-ac", "1", "-ar", "44100", "-b:a", "160k", out]);
  fs.rmSync(wav, { force: true });
}

const num = (v: unknown, d: number, lo: number, hi: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

export function registerVoix(app: Express) {
  app.get("/api/voix/etat", (_req, res) => {
    res.json({ moteur: Boolean(enginePython()), installation: installing ? { id: installing.id } : null, dossier: ENV_DIR, base: Object.fromEntries(Object.entries(BASE_VOICES).map(([k, v]) => [k, v.label])) });
  });
  app.post("/api/voix/installer", (_req, res) => {
    if (enginePython()) return res.json({ ok: true, deja: true });
    if (!installing) {
      installing = newJob("installation", "Préparation");
      void install(installing);
    }
    res.json({ id: installing.id });
  });
  app.get("/api/voix/modeles", (_req, res) => res.json({ modeles: listModeles() }));
  app.post("/api/voix/modeles", express.raw({ type: () => true, limit: "200mb" }), async (req, res) => {
    try {
      if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Error("Fichier vide");
      const name = String(req.query.name || "Ma voix");
      const debut = Number(req.query.debut) || 0;
      const fin = Number(req.query.fin) || 0;
      // Fichier simple (enregistrement au micro, échantillon propre) : tout de suite.
      if (req.query.isoler !== "1" && !debut && !fin) return void res.json({ modele: await addModele(name, req.body) });
      // Documentaire, vidéo, son avec musique : passage choisi, voix isolée, en tâche.
      const j = newJob("modele", "Réception du fichier");
      const src = path.join(ENV_DIR, "tmp", `voix-${j.id}-source`);
      fs.mkdirSync(path.dirname(src), { recursive: true });
      fs.writeFileSync(src, req.body);
      void modeleDepuisSon(src, name, { debut, fin, isoler: req.query.isoler === "1" }, j)
        .catch((e) => { j.status = "erreur"; j.error = (e as Error).message; })
        .finally(() => fs.rmSync(src, { force: true }));
      res.json({ id: j.id });
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });
  /** Depuis le Montage : un son de la piste son (fichier de la musique), entre debut et fin, devient une voix. */
  app.post("/api/voix/modeles/depuis-son", (req, res) => {
    const b = (req.body ?? {}) as { file?: string; debut?: number; fin?: number; name?: string; isoler?: boolean };
    const src = path.join(MUSIC_DIR, path.basename(String(b.file ?? "")));
    if (!b.file || !fs.existsSync(src)) return void res.status(400).json({ error: "Son introuvable dans la musique de Rehook" });
    const j = newJob("modele", "Préparation");
    void modeleDepuisSon(src, String(b.name || "Voix du montage"), { debut: Number(b.debut) || 0, fin: Number(b.fin) || 0, isoler: b.isoler !== false }, j).catch((e) => {
      j.status = "erreur";
      j.error = (e as Error).message;
    });
    res.json({ id: j.id });
  });
  app.get("/api/voix/modeles/:id/echantillon", (req, res) => {
    const f = modeleRef(req.params.id);
    if (!fs.existsSync(f)) return res.status(404).end();
    res.sendFile(f);
  });
  app.patch("/api/voix/modeles/:id", (req, res) => {
    const f = path.join(MODELES_DIR, path.basename(req.params.id), "meta.json");
    if (!fs.existsSync(f)) return res.status(404).json({ error: "Voix introuvable" });
    const m = JSON.parse(fs.readFileSync(f, "utf8")) as Modele;
    if (typeof req.body?.name === "string" && req.body.name.trim()) m.name = req.body.name.trim().slice(0, 60);
    fs.writeFileSync(f, JSON.stringify(m, null, 1));
    res.json({ modele: m });
  });
  app.delete("/api/voix/modeles/:id", (req, res) => {
    fs.rmSync(path.join(MODELES_DIR, path.basename(req.params.id)), { recursive: true, force: true });
    res.json({ ok: true });
  });

  // Dire un texte avec une voix.
  app.post("/api/voix/creer", (req, res) => {
    const text = String(req.body?.text ?? "").trim();
    const voix = String(req.body?.voix ?? "base:remy");
    if (!text) return res.status(400).json({ error: "Écris le texte à dire." });
    if (text.length > 5000) return res.status(400).json({ error: "Texte trop long (5 000 signes au plus)." });
    const lang = String(req.body?.lang ?? "fr").slice(0, 5);
    const r: Reglages = { vitesse: num(req.body?.vitesse, 1, 0.7, 1.4), hauteur: num(req.body?.hauteur, 0, -6, 6), expressivite: num(req.body?.expressivite, 0.5, 0.25, 1) };
    const j = newJob("creation", "Préparation");
    res.json({ id: j.id });
    void (async () => {
      try {
        const wav = path.join(DATA_DIR, "voix", `creation-${j.id}.wav`);
        fs.mkdirSync(path.dirname(wav), { recursive: true });
        j.step = voix.startsWith("base:") ? "Voix de base" : "Chargement du moteur de voix (la première fois, quelques minutes)";
        j.progress = 0.05;
        await sayWithVoice(text, voix, lang, r, wav, j);
        await finish(j, wav, String(req.body?.nom ?? ""), { text, voix, lang }, r);
      } catch (e) {
        j.status = "erreur";
        j.error = (e as Error).message;
      }
    })();
  });

  // Changer la voix d'un enregistrement (garder les mots et le ton, prendre le timbre d'une voix importée).
  app.post("/api/voix/convertir", express.raw({ type: () => true, limit: "200mb" }), (req, res) => {
    const voix = String(req.query.voix ?? "");
    const py = enginePython();
    if (!py) return res.status(400).json({ error: "Le moteur de voix n'est pas installé." });
    if (!fs.existsSync(modeleRef(voix))) return res.status(400).json({ error: "Choisis une de tes voix." });
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: "Fichier vide" });
    const r: Reglages = { vitesse: num(req.query.vitesse, 1, 0.7, 1.4), hauteur: num(req.query.hauteur, 0, -6, 6), expressivite: 0.5 };
    const j = newJob("conversion", "Préparation");
    res.json({ id: j.id });
    void (async () => {
      try {
        const dir = path.join(DATA_DIR, "voix");
        fs.mkdirSync(dir, { recursive: true });
        const raw = path.join(dir, `source-${j.id}`);
        fs.writeFileSync(raw, req.body);
        const src = raw + ".wav";
        await ffmpeg(["-y", "-i", raw, "-ac", "1", "-ar", "24000", src]);
        fs.rmSync(raw, { force: true });
        const wav = path.join(dir, `conversion-${j.id}.wav`);
        const reqFile = wav + ".json";
        fs.writeFileSync(reqFile, JSON.stringify({ mode: "vc", ref: modeleRef(voix), source: src, out: wav }));
        j.step = "Changement de voix";
        j.progress = 0.2;
        await run(py, [SCRIPT, reqFile], j);
        fs.rmSync(reqFile, { force: true });
        fs.rmSync(src, { force: true });
        await finish(j, wav, String(req.query.nom ?? "voix-changee"), { voix, conversion: true, text: String(req.query.nom ?? "") }, r);
      } catch (e) {
        j.status = "erreur";
        j.error = (e as Error).message;
      }
    })();
  });

  app.get("/api/voix/jobs/:id", (req, res) => {
    const j = jobs.find((x) => x.id === Number(req.params.id));
    if (!j) return res.status(404).json({ error: "Tâche introuvable" });
    res.json(j);
  });
  app.get("/api/voix/creations", (_req, res) => {
    fs.mkdirSync(CREATIONS_DIR, { recursive: true });
    const files = fs
      .readdirSync(CREATIONS_DIR)
      .filter((f) => /\.(mp3|wav|m4a|ogg|opus|webm|aac|flac)$/i.test(f))
      .map((f) => {
        let meta: Record<string, unknown> = {};
        try {
          meta = JSON.parse(fs.readFileSync(path.join(CREATIONS_DIR, f + ".json"), "utf8"));
        } catch {
          // fichier importé à la main
        }
        const st = fs.statSync(path.join(CREATIONS_DIR, f));
        return { name: f, url: `/public/miftah-voix/${encodeURIComponent(f)}`, text: (meta.text as string) ?? "", voix: (meta.voix as string) ?? "", createdAt: (meta.createdAt as number) ?? st.mtimeMs };
      })
      .sort((a, b) => b.createdAt - a.createdAt);
    res.json({ creations: files });
  });
  app.delete("/api/voix/creations/:name", (req, res) => {
    const f = path.join(CREATIONS_DIR, path.basename(req.params.name));
    fs.rmSync(f, { force: true });
    fs.rmSync(f + ".json", { force: true });
    res.json({ ok: true });
  });
}
