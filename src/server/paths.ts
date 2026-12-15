import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

/** Racine du projet niche/ (deux niveaux au-dessus de src/server). */
export const ROOT = path.resolve(here, "..", "..");
// .env lu ici, tout au début : les dossiers ci-dessous peuvent en dépendre.
try {
  process.loadEnvFile(path.join(ROOT, ".env"));
} catch {
  // pas de .env
}
export const DATA_DIR = path.join(ROOT, "data");
/** Dossier public de Remotion : polices, musique, et les fichiers par rendu. */
export const PUBLIC_DIR = path.join(DATA_DIR, "public");
export const COVERS_DIR = path.join(DATA_DIR, "covers");
/** Ancien dossier des rendus (toujours servi, pour les fichiers déjà faits). */
export const LEGACY_RENDERS_DIR = path.join(DATA_DIR, "renders");
/** Rendus, exports et fusions : REHOOK_RENDERS_DIR dans .env pour les mettre sur un autre disque (ex. D:\REHOOK-rendus). */
export const RENDERS_DIR = process.env.REHOOK_RENDERS_DIR || LEGACY_RENDERS_DIR;
export const JOBS_PUBLIC_DIR = path.join(PUBLIC_DIR, "jobs");
export const VIDEO_ENTRY = path.join(ROOT, "src", "video", "index.ts");

/** Fichier de rendu déjà fait : dans le dossier des rendus actuel, sinon dans l'ancien. */
export function renderFile(name: string): string {
  const a = path.join(RENDERS_DIR, name);
  if (RENDERS_DIR === LEGACY_RENDERS_DIR || fs.existsSync(a)) return a;
  const b = path.join(LEGACY_RENDERS_DIR, name);
  return fs.existsSync(b) ? b : a;
}
