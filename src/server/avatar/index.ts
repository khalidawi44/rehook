// Avatars parlants (Fabrice, 19/12/2026) : un visage filmé (ou une photo) dit une voix du Labo ou un son importé.
// Seule la bouche est refaite, image par image ; clignements et mouvements de tête sont ceux de la vraie vidéo.
// Le calcul tourne sur le PC, dans le moteur Python du Labo des voix, sans carte graphique.
// Chaque visage est enregistré avec le nom de la personne et la déclaration d'accord : pas de visage sans accord.
import type { Express } from "express";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { DATA_DIR, ROOT } from "../paths.js";
import { FFMPEG, mediaDuration } from "../media.js";
import { MUSIC_DIR } from "../montage.js";
import { CREATIONS_DIR, ENV_DIR, enginePython } from "../voix/index.js";
import { registerCaptureFile } from "../captures.js";
import { inActiveChannel, tagItem, untagItem } from "../scope.js";

const execFileP = promisify(execFile);
const VISAGES_DIR = path.join(DATA_DIR, "avatars", "visages");
/** Modèle et détecteur de visage : à côté du moteur de voix (même disque), jamais dans le dépôt. */
const MODELES_DIR = path.join(ENV_DIR, "avatar");
const SCRIPT = path.join(ROOT, "tools", "avatar-levres.py");
const SCRIPT_ANIM = path.join(ROOT, "tools", "avatar-animer.py");
const PRET = path.join(MODELES_DIR, ".pret");

// Fichiers du modèle (Wav2Lip, usage personnel et non commercial) et du détecteur de visage (YuNet, OpenCV), avec leur empreinte.
const FICHIERS: { dest: string; url: string; sha256?: string; mo: number }[] = [
  { dest: "models/conv.py", url: "https://raw.githubusercontent.com/Rudrabha/Wav2Lip/master/models/conv.py", sha256: "9cdf6a033f3105daee400df8f8e32711c161b16f1811387b7409be2d0ef5d1bb", mo: 0 },
  { dest: "models/wav2lip.py", url: "https://raw.githubusercontent.com/Rudrabha/Wav2Lip/master/models/wav2lip.py", sha256: "a02b54288f8200332ee4f0ea0c8013bca542b94d8149e514ac25a742a7a70e66", mo: 0 },
  { dest: "yunet.onnx", url: "https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx", sha256: "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4", mo: 0.2 },
  { dest: "wav2lip_gan.pth", url: "https://huggingface.co/Nekochu/Wav2Lip/resolve/main/wav2lip_gan.pth", sha256: "ca9ab7b7b812c0e80a6e70a5977c545a1e8a365a6c49d5e533023c034d7ac3d8", mo: 416 },
];

export type Visage = { id: string; nom: string; personne: string; accordLe: number; fichier: string; video: boolean; durationS: number; createdAt: number };
type Job = { id: number; kind: "installation" | "creation"; status: "en cours" | "terminé" | "erreur"; progress: number; step: string; error?: string; result?: { captureId: string; url: string; name: string; durationS: number }; createdAt: number };
const jobs: Job[] = [];
let nextId = 1;
const newJob = (kind: Job["kind"], step: string): Job => {
  const j: Job = { id: nextId++, kind, status: "en cours", progress: 0, step, createdAt: Date.now() };
  jobs.unshift(j);
  jobs.splice(20);
  return j;
};
/** Une création ou une installation tourne : pas de redémarrage de Rehook pendant ce temps. */
export const avatarBusy = () => jobs.some((j) => j.status === "en cours");
const pret = () => fs.existsSync(PRET) && FICHIERS.every((f) => fs.existsSync(path.join(MODELES_DIR, f.dest)));

function envMoteur(): Record<string, string> {
  const tmp = path.join(ENV_DIR, "tmp");
  fs.mkdirSync(tmp, { recursive: true });
  return { TMP: tmp, TEMP: tmp, TMPDIR: tmp, PIP_CACHE_DIR: path.join(ENV_DIR, "pip-cache"), PYTHONIOENCODING: "utf-8", PYTHONUNBUFFERED: "1" };
}

function run(cmd: string, args: string[], onLine: (l: string) => void, timeoutMs = 6 * 3600_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd: ROOT, windowsHide: true, env: { ...process.env, ...envMoteur() } });
    let tail = "";
    const t = setTimeout(() => p.kill(), timeoutMs);
    const eat = (d: Buffer) => {
      for (const l of d.toString().split(/\r?\n/)) {
        if (!l.trim()) continue;
        tail = (tail + "\n" + l).slice(-1200);
        onLine(l);
      }
    };
    p.stdout.on("data", eat);
    p.stderr.on("data", eat);
    p.on("error", (e) => { clearTimeout(t); reject(e); });
    p.on("close", (code) => {
      clearTimeout(t);
      if (code === 0) return resolve();
      const dit = tail.split("\n").filter((l) => l.startsWith("ERREUR ")).pop();
      reject(new Error(dit ? dit.slice(7) : `arrêt (code ${code}) : ${tail.split("\n").filter(Boolean).slice(-2).join(" / ")}`));
    });
  });
}

async function telecharger(f: (typeof FICHIERS)[number], onPart: (p: number) => void) {
  const dest = path.join(MODELES_DIR, f.dest);
  const sha = (file: string) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  if (fs.existsSync(dest) && (!f.sha256 || sha(dest) === f.sha256)) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const r = await fetch(f.url, { redirect: "follow" });
  if (!r.ok || !r.body) throw new Error(`Téléchargement refusé (${r.status}) : ${f.dest}`);
  const total = Number(r.headers.get("content-length") ?? 0);
  const tmp = dest + ".part";
  const out = fs.createWriteStream(tmp);
  let lu = 0;
  for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
    out.write(chunk);
    lu += chunk.length;
    if (total) onPart(lu / total);
  }
  await new Promise<void>((res, rej) => out.end((e?: Error | null) => (e ? rej(e) : res())));
  if (f.sha256 && sha(tmp) !== f.sha256) {
    fs.rmSync(tmp, { force: true });
    throw new Error(`Fichier ${f.dest} différent de celui attendu : téléchargement abandonné.`);
  }
  fs.renameSync(tmp, dest);
}

async function installer(j: Job) {
  try {
    const py = enginePython();
    if (!py) throw new Error("Installe d'abord le moteur de voix (onglet « 🗣️ Voix », bouton « Installer le moteur de voix ») : l'avatar s'appuie dessus.");
    j.step = "Outils d'image et de son";
    await run(py, ["-m", "pip", "install", "opencv-python-headless", "librosa"], () => {});
    j.progress = 0.15;
    fs.mkdirSync(path.join(MODELES_DIR, "models"), { recursive: true });
    fs.writeFileSync(path.join(MODELES_DIR, "models", "__init__.py"), "");
    const poids = FICHIERS.reduce((a, f) => a + Math.max(0.1, f.mo), 0);
    let fait = 0;
    for (const f of FICHIERS) {
      j.step = f.mo > 50 ? `Téléchargement du modèle (${f.mo} Mo)` : "Téléchargement des fichiers du modèle";
      await telecharger(f, (p) => (j.progress = 0.15 + 0.8 * ((fait + p * Math.max(0.1, f.mo)) / poids)));
      fait += Math.max(0.1, f.mo);
    }
    j.step = "Vérification";
    await run(py, ["-c", "import cv2, librosa, torch; cv2.FaceDetectorYN; print('ok')"], () => {});
    fs.writeFileSync(PRET, new Date().toISOString());
    j.progress = 1;
    j.status = "terminé";
    j.step = "Moteur d'avatar installé";
  } catch (e) {
    j.status = "erreur";
    j.error = (e as Error).message;
  }
}

// ---------- visages ----------
const SAFE_ID = /^[a-z0-9]{6,24}$/;
const dirOf = (id: string) => path.join(VISAGES_DIR, id);
function tousVisages(): Visage[] {
  if (!fs.existsSync(VISAGES_DIR)) return [];
  return fs
    .readdirSync(VISAGES_DIR)
    .map((id) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(dirOf(id), "fiche.json"), "utf8")) as Visage;
      } catch {
        return null;
      }
    })
    .filter((v): v is Visage => !!v && fs.existsSync(path.join(dirOf(v.id), v.fichier)))
    .sort((a, b) => b.createdAt - a.createdAt);
}
/** Les visages de la chaîne active seulement (cloisonnement). */
const visages = () => inActiveChannel("visage", tousVisages(), (v) => v.id);

async function ajouterVisage(body: Buffer, type: string, nom: string, personne: string): Promise<Visage> {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const video = !/^image\//.test(type);
  const ext = video ? ".mp4" : /png/.test(type) ? ".png" : /webp/.test(type) ? ".webp" : ".jpg";
  fs.mkdirSync(dirOf(id), { recursive: true });
  const brut = path.join(dirOf(id), "brut" + (video ? ".bin" : ext));
  fs.writeFileSync(brut, body);
  const fichier = "visage" + ext;
  try {
    if (video) {
      // 30 s au plus, sans son, format lisible partout.
      await execFileP(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", brut, "-t", "30", "-an", "-vf", "scale='min(1920,iw)':-2:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p", path.join(dirOf(id), fichier)]);
      fs.rmSync(brut, { force: true });
    } else fs.renameSync(brut, path.join(dirOf(id), fichier));
    await execFileP(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", path.join(dirOf(id), fichier), "-frames:v", "1", "-vf", "scale=360:-2", path.join(dirOf(id), "apercu.jpg")]);
  } catch {
    fs.rmSync(dirOf(id), { recursive: true, force: true });
    throw new Error("Fichier illisible : il faut une vidéo (MP4, MOV) ou une photo (JPG, PNG).");
  }
  const v: Visage = { id, nom: nom.trim().slice(0, 60) || "Visage", personne: personne.trim().slice(0, 80), accordLe: Math.floor(Date.now() / 1000), fichier, video, durationS: video ? ((await mediaDuration(path.join(dirOf(id), fichier))) ?? 0) : 0, createdAt: Math.floor(Date.now() / 1000) };
  fs.writeFileSync(path.join(dirOf(id), "fiche.json"), JSON.stringify(v, null, 2));
  tagItem("visage", id);
  return v;
}

// ---------- création ----------
/** Réglages d'animation d'une photo (tête, clignements, vent, bisou, cœur, neige) et musique de fond. */
export type Anim = { tete: number; clignements: boolean; yeux: number; vent: number; bisou: boolean; coeur: { x: number; y: number; envol: boolean } | null; neige: boolean };
type Options = { anim: Anim | null; musique: { file: string; volume: number } | null };
const num = (v: unknown, d: number, a: number, b: number) => (Number.isFinite(Number(v)) ? Math.max(a, Math.min(b, Number(v))) : d);
function lireOptions(raw: unknown): Options {
  const o = (raw && typeof raw === "object" ? raw : {}) as { anim?: Record<string, unknown>; musique?: Record<string, unknown> };
  const a = o.anim;
  const c = a?.coeur as Record<string, unknown> | undefined;
  const m = o.musique;
  const file = m ? path.basename(String(m.file ?? "")) : "";
  return {
    anim: a
      ? { tete: num(a.tete, 0.6, 0, 1), clignements: a.clignements !== false, yeux: num(a.yeux, 1, 0.6, 1.8), vent: num(a.vent, 0, 0, 1), bisou: !!a.bisou, coeur: c ? { x: num(c.x, 0.5, 0, 1), y: num(c.y, 0.5, 0, 1), envol: !!c.envol } : null, neige: !!a.neige }
      : null,
    musique: file && fs.existsSync(path.join(MUSIC_DIR, file)) ? { file, volume: num(m!.volume, 0.2, 0, 1) } : null,
  };
}

async function creer(j: Job, v: Visage, son: string, nomSon: string, opt: Options = { anim: null, musique: null }) {
  const tmp = path.join(ENV_DIR, "tmp");
  fs.mkdirSync(tmp, { recursive: true });
  const f = (n: string) => path.join(tmp, `avatar-${j.id}-${n}`);
  const wav = f("voix16.wav");
  const out = f("sortie.mp4");
  const aSupprimer = [wav, out, f("base.mp4"), f("levres.mp4"), f("son.wav"), f("reglages.json")];
  try {
    const py = enginePython();
    if (!py || !pret()) throw new Error("Le moteur d'avatar n'est pas installé.");
    const visage = path.join(dirOf(v.id), v.fichier);
    // Une photo peut être animée ; une vidéo garde ses propres mouvements.
    const anim = !v.video ? opt.anim : null;
    const voixS = Math.min(600, (await mediaDuration(son)) ?? 0);
    if (voixS < 0.5) throw new Error("Son trop court ou illisible.");
    const finS = anim && (anim.bisou || anim.coeur?.envol) ? 3.0 : anim ? 0.6 : 0;
    const duree = voixS + finS;
    j.step = "Préparation de la voix";
    await execFileP(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", son, "-af", `apad=pad_dur=${finS + 0.2}`, "-t", duree.toFixed(3), "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wav]);
    const suivre = (de: number, a: number, nom?: string) => (l: string) => {
      if (l.startsWith("PROGRESS ")) j.progress = Math.min(0.99, de + (a - de) * (Number(l.slice(9)) || 0));
      else if (l.startsWith("ETAPE ")) j.step = l.slice(6);
      else if (nom) j.step = nom;
    };
    if (!anim && !opt.musique) {
      await run(py, [SCRIPT, "--visage", visage, "--voix", wav, "--sortie", out, "--modeles", MODELES_DIR, "--ffmpeg", FFMPEG], suivre(0, 1));
    } else {
      // Son final : la voix telle quelle, la musique dessous si demandée.
      const sonFinal = f("son.wav");
      const voixF = `[0:a]aresample=48000,apad=pad_dur=${finS + 0.2}[v]`;
      if (opt.musique) {
        await execFileP(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", son, "-stream_loop", "-1", "-i", path.join(MUSIC_DIR, opt.musique.file), "-filter_complex", `${voixF};[1:a]aresample=48000,volume=${opt.musique.volume.toFixed(2)},afade=t=in:d=0.6,afade=t=out:st=${Math.max(0, duree - 1.5).toFixed(2)}:d=1.5[m];[v][m]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[a]`, "-map", "[a]", "-t", duree.toFixed(3), "-ac", "2", "-ar", "48000", sonFinal]);
      } else {
        await execFileP(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", son, "-filter_complex", `${voixF}`, "-map", "[v]", "-t", duree.toFixed(3), "-ac", "2", "-ar", "48000", sonFinal]);
      }
      if (anim) {
        const masque = path.join(dirOf(v.id), "vent.png");
        const reglages = { ...anim, fin: finS, masque: anim.vent > 0 && fs.existsSync(masque) ? masque : null };
        fs.writeFileSync(f("reglages.json"), JSON.stringify(reglages));
        const commun = ["--image", visage, "--reglages", f("reglages.json"), "--duree", duree.toFixed(3), "--modeles", MODELES_DIR, "--ffmpeg", FFMPEG];
        j.step = "Animation de la photo (tête, yeux, vent)";
        await run(py, [SCRIPT_ANIM, "base", ...commun, "--sortie", f("base.mp4")], suivre(0, 0.3));
        await run(py, [SCRIPT, "--visage", f("base.mp4"), "--voix", wav, "--sortie", f("levres.mp4"), "--modeles", MODELES_DIR, "--ffmpeg", FFMPEG, "--cote-max", "1300"], suivre(0.3, 0.7));
        j.step = "Bisou, cœur, neige et son";
        await run(py, [SCRIPT_ANIM, "effets", ...commun, "--video", f("levres.mp4"), "--son", sonFinal, "--sortie", out], suivre(0.7, 1));
      } else {
        await run(py, [SCRIPT, "--visage", visage, "--voix", wav, "--sortie", f("levres.mp4"), "--modeles", MODELES_DIR, "--ffmpeg", FFMPEG], suivre(0, 0.95));
        j.step = "Ajout de la musique";
        await execFileP(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", f("levres.mp4"), "-i", sonFinal, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", out]);
      }
    }
    if (!fs.existsSync(out)) throw new Error("La vidéo n'a pas été écrite.");
    j.step = "Rangement dans les enregistrements";
    const name = `Avatar ${v.nom} : ${nomSon.replace(/\.[^.]+$/, "").slice(0, 50)}`;
    const cap = await registerCaptureFile(out, name);
    j.result = { captureId: cap.id, url: cap.url, name: cap.name, durationS: cap.durationS };
    j.progress = 1;
    j.status = "terminé";
    j.step = "Avatar prêt";
  } catch (e) {
    j.status = "erreur";
    j.error = (e as Error).message;
  } finally {
    for (const x of aSupprimer) fs.rmSync(x, { force: true });
  }
}

/** Sons proposés : les créations du Labo des voix et les sons de la bibliothèque. */
function sonsDisponibles(): { kind: "voix" | "musique"; file: string; label: string; url: string }[] {
  const lire = (dir: string, kind: "voix" | "musique", base: string) => {
    try {
      return fs
        .readdirSync(dir)
        .filter((f) => /\.(mp3|wav|m4a|ogg|opus|aac|flac)$/i.test(f))
        .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
        .sort((a, b) => b.t - a.t)
        .slice(0, 80)
        .map(({ f }) => ({ kind, file: f, label: f.replace(/\.[^.]+$/, ""), url: `${base}/${encodeURIComponent(f)}` }));
    } catch {
      return [];
    }
  };
  return [...lire(CREATIONS_DIR, "voix", "/public/miftah-voix"), ...lire(MUSIC_DIR, "musique", "/public/music")];
}

export function registerAvatar(app: Express) {
  app.get("/api/avatar/etat", (_req, res) => {
    res.json({ moteurVoix: Boolean(enginePython()), pret: pret(), dossier: MODELES_DIR, visages: visages().map((v) => ({ ...v, vent: fs.existsSync(path.join(dirOf(v.id), "vent.png")) })), sons: sonsDisponibles(), jobs: jobs.slice(0, 8) });
  });
  app.post("/api/avatar/installer", (_req, res) => {
    if (pret()) return void res.json({ ok: true, deja: true });
    const enCours = jobs.find((j) => j.kind === "installation" && j.status === "en cours");
    if (enCours) return void res.json({ id: enCours.id });
    const j = newJob("installation", "Préparation");
    void installer(j);
    res.json({ id: j.id });
  });
  app.post("/api/avatar/visages", express.raw({ type: () => true, limit: "600mb" }), async (req, res) => {
    try {
      if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Error("Fichier vide");
      const personne = String(req.query.personne ?? "").trim();
      // Garde-fou : pas de visage sans le nom de la personne et la déclaration d'accord.
      if (!personne) throw new Error("Indique le nom de la personne filmée.");
      if (req.query.accord !== "1") throw new Error("Il faut l'accord de la personne pour faire parler son visage : coche la case.");
      res.json({ visage: await ajouterVisage(req.body, String(req.query.type ?? req.headers["content-type"] ?? ""), String(req.query.nom ?? ""), personne) });
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });
  app.get("/api/avatar/visages/:id/:quoi", (req, res) => {
    const id = String(req.params.id);
    const v = SAFE_ID.test(id) ? tousVisages().find((x) => x.id === id) : null;
    if (!v) return void res.status(404).end();
    const quoi = req.params.quoi;
    const fichier = path.join(dirOf(id), quoi === "apercu" ? "apercu.jpg" : quoi === "vent" ? "vent.png" : v.fichier);
    if (!fs.existsSync(fichier)) return void res.status(404).end();
    res.sendFile(fichier, { headers: { "Cache-Control": "no-cache" } });
  });
  // Zone des cheveux peinte sur la photo : c'est elle que le vent fait bouger.
  app.post("/api/avatar/visages/:id/vent", express.raw({ type: () => true, limit: "20mb" }), (req, res) => {
    const id = String(req.params.id);
    const body = req.body as Buffer;
    if (!SAFE_ID.test(id) || !fs.existsSync(dirOf(id))) return void res.status(404).json({ error: "Visage inconnu" });
    if (!Buffer.isBuffer(body) || body.length < 50 || body.subarray(1, 4).toString() !== "PNG") return void res.status(400).json({ error: "Image illisible" });
    fs.writeFileSync(path.join(dirOf(id), "vent.png"), body);
    res.json({ ok: true });
  });
  app.delete("/api/avatar/visages/:id", (req, res) => {
    const id = String(req.params.id);
    if (!SAFE_ID.test(id) || !fs.existsSync(dirOf(id))) return void res.status(404).json({ error: "Visage inconnu" });
    fs.rmSync(dirOf(id), { recursive: true, force: true });
    untagItem("visage", id);
    res.json({ ok: true });
  });
  // Son choisi dans Rehook (voix du Labo, bibliothèque) …
  app.post("/api/avatar/creer", (req, res) => {
    const v = visages().find((x) => x.id === String(req.body?.visage ?? ""));
    if (!v) return void res.status(404).json({ error: "Visage inconnu" });
    const kind = req.body?.son?.kind === "musique" ? "musique" : "voix";
    const file = path.basename(String(req.body?.son?.file ?? ""));
    const son = path.join(kind === "voix" ? CREATIONS_DIR : MUSIC_DIR, file);
    if (!file || !fs.existsSync(son)) return void res.status(404).json({ error: "Son introuvable" });
    if (avatarBusy()) return void res.status(409).json({ error: "Un avatar est déjà en cours de calcul : attends qu'il finisse." });
    const j = newJob("creation", "Préparation");
    void creer(j, v, son, file, lireOptions(req.body?.options));
    res.json({ id: j.id });
  });
  // … ou son envoyé depuis le PC.
  app.post("/api/avatar/creer-fichier", express.raw({ type: () => true, limit: "300mb" }), (req, res) => {
    const v = visages().find((x) => x.id === String(req.query.visage ?? ""));
    if (!v) return void res.status(404).json({ error: "Visage inconnu" });
    if (!Buffer.isBuffer(req.body) || !req.body.length) return void res.status(400).json({ error: "Son vide" });
    if (avatarBusy()) return void res.status(409).json({ error: "Un avatar est déjà en cours de calcul : attends qu'il finisse." });
    const j = newJob("creation", "Réception du son");
    const src = path.join(ENV_DIR, "tmp", `avatar-${j.id}-son`);
    fs.mkdirSync(path.dirname(src), { recursive: true });
    fs.writeFileSync(src, req.body);
    let options: unknown = null;
    try {
      options = JSON.parse(String(req.query.options ?? "null"));
    } catch {
      // réglages illisibles : sans animation
    }
    void creer(j, v, src, String(req.query.nom ?? "son"), lireOptions(options)).finally(() => fs.rmSync(src, { force: true }));
    res.json({ id: j.id });
  });
  app.get("/api/avatar/jobs/:id", (req, res) => {
    const j = jobs.find((x) => x.id === Number(req.params.id));
    if (!j) return void res.status(404).json({ error: "Tâche inconnue" });
    res.json(j);
  });
}
