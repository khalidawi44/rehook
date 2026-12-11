// Sons « studio » : le son d'un onglet ou du PC, reçu tel quel (PCM 16 bits, sans compression) pendant
// l'enregistrement, puis rangé en WAV dans la bibliothèque de musiques (data/public/music).
import fs from "node:fs";
import path from "node:path";
import { MUSIC_DIR } from "./montage.js";

const SAFE_ID = /^[a-z0-9]{6,24}$/;
const pcm = (id: string) => path.join(MUSIC_DIR, `.rec-${id}.pcm`);
const meta = (id: string) => path.join(MUSIC_DIR, `.rec-${id}.json`);
type Meta = { name: string; rate: number; channels: number };

export function beginSound(name: string, rate: number, channels: number): { id: string } {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const m: Meta = { name: name.trim(), rate: Math.min(192000, Math.max(8000, Math.round(rate) || 48000)), channels: channels === 1 ? 1 : 2 };
  fs.writeFileSync(pcm(id), "");
  fs.writeFileSync(meta(id), JSON.stringify(m));
  return { id };
}

export function appendSound(id: string, chunk: Buffer): boolean {
  if (!SAFE_ID.test(id) || !fs.existsSync(meta(id))) return false;
  fs.appendFileSync(pcm(id), chunk);
  return true;
}

function wavHeader(bytes: number, rate: number, channels: number): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + bytes, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * channels * 2, 28);
  h.writeUInt16LE(channels * 2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(bytes, 40);
  return h;
}

/** Fin : le PCM devient un WAV dans la bibliothèque. Le fichier brut n'est supprimé qu'une fois le WAV écrit. */
export async function finishSound(id: string, newName = ""): Promise<{ file: string; name: string; url: string; durationS: number } | null> {
  if (!SAFE_ID.test(id) || !fs.existsSync(meta(id))) return null;
  const m = JSON.parse(fs.readFileSync(meta(id), "utf8")) as Meta;
  const frame = m.channels * 2;
  const bytes = Math.floor((fs.existsSync(pcm(id)) ? fs.statSync(pcm(id)).size : 0) / frame) * frame;
  if (bytes === 0) {
    fs.rmSync(pcm(id), { force: true });
    fs.rmSync(meta(id), { force: true });
    return null;
  }
  const base = (newName.trim() || m.name || `son-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`).replace(/[^\p{L}\p{N} _.-]/gu, "").trim().replace(/\.[^.]+$/, "") || "son";
  let file = `${base}.wav`;
  for (let n = 2; fs.existsSync(path.join(MUSIC_DIR, file)); n++) file = `${base}-${n}.wav`;
  const tmp = path.join(MUSIC_DIR, `.rec-${id}.wav.tmp`);
  await new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(tmp);
    out.on("error", reject);
    out.on("finish", resolve);
    out.write(wavHeader(bytes, m.rate, m.channels));
    fs.createReadStream(pcm(id), { end: bytes - 1 }).on("error", reject).pipe(out);
  });
  fs.renameSync(tmp, path.join(MUSIC_DIR, file));
  fs.rmSync(pcm(id), { force: true });
  fs.rmSync(meta(id), { force: true });
  return { file, name: file.replace(/\.wav$/, ""), url: `/public/music/${encodeURIComponent(file)}`, durationS: bytes / frame / m.rate };
}

/** Un enregistrement reçoit encore du son (dernier morceau il y a moins de 30 s) : pas de redémarrage pendant ce temps. */
export function soundsBusy(): boolean {
  try {
    return fs.readdirSync(MUSIC_DIR).some((f) => /^\.rec-[a-z0-9]+\.pcm$/.test(f) && Date.now() - fs.statSync(path.join(MUSIC_DIR, f)).mtimeMs < 30_000);
  } catch {
    return false;
  }
}

/** Au démarrage : un enregistrement coupé net (panne, fermeture) est rangé quand même. */
export async function recoverSounds() {
  for (const f of fs.readdirSync(MUSIC_DIR)) {
    const m = f.match(/^\.rec-([a-z0-9]+)\.json$/);
    if (m) await finishSound(m[1]).catch((e) => console.warn("[rehook] reprise d'un son :", (e as Error).message));
  }
}

/** Image d'illustration d'un son de la bibliothèque : posée à côté du fichier. */
export function saveSoundCover(file: string, image: Buffer): boolean {
  const safe = path.basename(file);
  if (!fs.existsSync(path.join(MUSIC_DIR, safe)) || !image.length) return false;
  fs.writeFileSync(path.join(MUSIC_DIR, safe + ".cover"), image);
  return true;
}
