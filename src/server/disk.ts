// Place libre sur le disque de Rehook : vérifiée avant un export, affichée dans « 📥 Tâches ».
import fs from "node:fs";
import { RENDERS_DIR } from "./paths.js";

export function freeBytes(dir = RENDERS_DIR): number | null {
  try {
    const st = fs.statfsSync(dir);
    return st.bavail * st.bsize;
  } catch {
    return null;
  }
}

const go = (b: number) => `${(b / 1e9).toFixed(1).replace(".", ",")} Go`;

/** Taille approximative d'un export vidéo (débit moyen selon la taille de l'image). */
export function estimateBytes(seconds: number, w: number, h: number): number {
  const mbps = w * h >= 1920 * 1080 * 0.9 ? 8 : w * h >= 1280 * 720 * 0.9 ? 5 : 3;
  return (seconds * mbps * 1e6) / 8;
}

/** Refuse de lancer un export qui remplirait le disque (le fichier serait cassé en route). */
export function checkSpace(needBytes: number) {
  const free = freeBytes();
  if (free == null) return;
  const need = needBytes * 1.2 + 500e6;
  if (free < need) throw new Error(`Plus assez de place sur le disque : ${go(free)} libres, il faut environ ${go(need)} pour cet export. Libère de la place (vieux rendus, vidéos en double), puis relance.`);
}

export const diskInfo = () => {
  const free = freeBytes();
  return free == null ? null : { free, label: `${go(free)} (dossier des rendus : ${RENDERS_DIR})`, low: free < 5e9 };
};
export const goLabel = go;
