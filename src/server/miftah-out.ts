// Créations du compte Miftâh : les exports audio et vidéo du Montage vont à la racine du dossier Miftâh du PC
// (MIFTAH_DIR dans .env, sinon E:\pro\10_Miftah s'il existe), pas dans Rehook. Claude les range ensuite.
// Les autres chaînes (GTA 6…) gardent leurs exports dans data/renders.
import fs from "node:fs";
import path from "node:path";
import { getSettings } from "./db.js";
import { freeBytes, goLabel } from "./disk.js";

export const MIFTAH_DIR = process.env.MIFTAH_DIR || (process.platform === "win32" && fs.existsSync("E:\\pro\\10_Miftah") ? "E:\\pro\\10_Miftah" : "");

/** La chaîne active (ou celle donnée) est-elle celle du compte Miftâh ? */
export function isMiftahChannel(id?: string): boolean {
  const s = getSettings();
  const ch = s.channels.find((c) => c.id === (id ?? s.activeChannel));
  return !!ch && /mift/i.test(`${ch.id} ${ch.name}`);
}

const clean = (n: string) =>
  n
    .replace(/[\\/:*?"<>|·]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90) || "creation";

/**
 * Déplace un fichier exporté à la racine du dossier Miftâh, sous un nom lisible (jamais d'écrasement).
 * Rend son chemin et l'adresse pour l'aperçu dans Rehook, ou null si le dossier Miftâh n'est pas là.
 */
export function moveToMiftah(file: string, name: string): { output: string; url: string } | null {
  if (!MIFTAH_DIR || !fs.existsSync(MIFTAH_DIR) || !fs.existsSync(file)) return null;
  // Pas assez de place sur le disque du dossier Miftâh : le fichier reste dans le dossier des rendus (rien n'est perdu).
  const free = freeBytes(MIFTAH_DIR);
  const size = fs.statSync(file).size;
  if (free != null && free < size + 300e6) {
    console.warn(`[rehook] dossier Miftâh plein (${goLabel(free)} libres) : ${path.basename(file)} reste dans ${path.dirname(file)}`);
    return null;
  }
  const ext = path.extname(file);
  const base = clean(name.replace(/\.[a-z0-9]{2,4}$/i, ""));
  let dest = path.join(MIFTAH_DIR, base + ext);
  for (let n = 2; fs.existsSync(dest); n++) dest = path.join(MIFTAH_DIR, `${base}-${n}${ext}`);
  fs.copyFileSync(file, dest);
  fs.rmSync(file, { force: true });
  return { output: dest, url: `/miftah-out/${encodeURIComponent(path.basename(dest))}` };
}

/** Sert un fichier de la racine du dossier Miftâh (aperçu et téléchargement dans Rehook). Rien d'autre. */
export function miftahOutFile(name: string): string | null {
  if (!MIFTAH_DIR) return null;
  const f = path.join(MIFTAH_DIR, path.basename(name));
  return /\.(mp4|mp3|wav|jpg|png)$/i.test(f) && fs.existsSync(f) ? f : null;
}
