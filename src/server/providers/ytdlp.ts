// Import par lien hors TikTok (YouTube, Instagram, Facebook, X, etc.) : on s'appuie sur yt-dlp, un outil libre
// qui sait lire ces pages. Rehook le télécharge une fois dans data/tools et le tient à jour.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { DATA_DIR } from "../paths.js";
import { FFMPEG } from "../media.js";
import type { CollectedVideo } from "../db.js";

const TOOLS_DIR = path.join(DATA_DIR, "tools");
const ASSET = process.platform === "win32" ? "yt-dlp.exe" : process.platform === "darwin" ? "yt-dlp_macos" : process.arch === "arm64" ? "yt-dlp_linux_aarch64" : "yt-dlp_linux";
const BIN = path.join(TOOLS_DIR, process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp");
const WEEK = 7 * 24 * 3600 * 1000;

let ready: Promise<string> | null = null;
/** Chemin de yt-dlp, téléchargé si besoin (et rafraîchi chaque semaine : les sites changent souvent). */
export function ensureYtDlp(): Promise<string> {
  if (process.env.YTDLP_PATH && fs.existsSync(process.env.YTDLP_PATH)) return Promise.resolve(process.env.YTDLP_PATH);
  if (fs.existsSync(BIN) && Date.now() - fs.statSync(BIN).mtimeMs < WEEK) return Promise.resolve(BIN);
  ready ??= (async () => {
    try {
      fs.mkdirSync(TOOLS_DIR, { recursive: true });
      const r = await fetch(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${ASSET}`, { redirect: "follow" });
      if (!r.ok) throw new Error(`téléchargement de yt-dlp refusé (${r.status})`);
      const tmp = BIN + ".part";
      fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
      fs.chmodSync(tmp, 0o755);
      fs.renameSync(tmp, BIN);
      return BIN;
    } catch (e) {
      // Hors ligne : l'ancienne version fait l'affaire si elle existe.
      if (fs.existsSync(BIN)) return BIN;
      throw new Error("Outil de téléchargement indisponible : " + (e as Error).message);
    } finally {
      ready = null;
    }
  })();
  return ready;
}

/** Option : lire les vidéos avec la session d'un navigateur du PC (YTDLP_COOKIES_BROWSER=firefox dans .env), pour les sites qui exigent d'être connecté. */
const cookieArgs = () => {
  const b = (process.env.YTDLP_COOKIES_BROWSER ?? "").trim().toLowerCase();
  return /^(firefox|chrome|edge|brave|opera|vivaldi|chromium|safari)$/.test(b) ? ["--cookies-from-browser", b] : [];
};

function run(args: string[], timeoutMs: number, onLine?: (l: string) => void, fullOut = false): Promise<string> {
  return ensureYtDlp().then(
    (bin) =>
      new Promise<string>((resolve, reject) => {
        const p = spawn(bin, [...cookieArgs(), ...args], { windowsHide: true });
        let out = "";
        let err = "";
        const t = setTimeout(() => { p.kill(); reject(new Error("trop long, abandon")); }, timeoutMs);
        p.stdout.on("data", (d: Buffer) => {
          out += d;
          if (onLine) for (const l of String(d).split(/\r?\n/)) if (l.trim()) onLine(l.trim());
          // Fiche JSON (-J) : on garde TOUT, elle dépasse souvent 200 Ko (sous-titres d'une vidéo longue).
          // La couper gardait la fin du JSON (« =srv2… », adresse d'un sous-titre) : import illisible (18/12/2026).
          if (!fullOut && out.length > 200_000) out = out.slice(-100_000);
          if (out.length > 200_000_000) { p.kill(); reject(new Error("réponse trop grosse")); }
        });
        p.stderr.on("data", (d: Buffer) => {
          err += d;
          if (onLine) for (const l of String(d).split(/\r?\n/)) if (l.trim()) onLine(l.trim());
          if (err.length > 200_000) err = err.slice(-100_000);
        });
        p.on("error", (e) => { clearTimeout(t); reject(e); });
        p.on("close", (code) => {
          clearTimeout(t);
          if (code === 0) return resolve(out);
          const last = err.split("\n").filter((l) => /ERROR/i.test(l)).pop() ?? err.trim().split("\n").pop() ?? "échec";
          reject(new Error(explain(last)));
        });
      }),
  );
}

/** Les refus les plus courants, dits simplement. */
function explain(line: string): string {
  const l = line.replace(/^ERROR:\s*/i, "").replace(/\[[^\]]+\]\s*[\w-]+:\s*/, "");
  if (/sign in|login required|not a bot|cookies|rate-limit|private/i.test(l)) return "Le site demande d'être connecté ou refuse cette machine (vidéo privée, limite d'âge ou blocage) : " + l.slice(0, 160);
  if (/unsupported url/i.test(l)) return "Ce lien n'est pas une page vidéo reconnue.";
  if (/unavailable|removed|not exist/i.test(l)) return "Vidéo indisponible ou supprimée.";
  return l.slice(0, 220);
}

const isHttp = (u: string) => /^https?:\/\/[^\s]+$/i.test(u);

type Info = { id?: string; extractor_key?: string; title?: string; description?: string; uploader?: string; uploader_id?: string; channel?: string; channel_id?: string; duration?: number; view_count?: number; like_count?: number; comment_count?: number; thumbnail?: string; timestamp?: number; webpage_url?: string; tags?: string[] };

/** Lit la fiche d'une vidéo (titre, compte, stats) sans la télécharger. */
export async function fetchGenericVideo(url: string, source = "import"): Promise<CollectedVideo> {
  if (!isHttp(url)) throw new Error("Lien non reconnu : " + url);
  const out = await run(["-J", "--no-playlist", "--no-warnings", "--", url], 90_000, undefined, true);
  const line = out.split(/\r?\n/).reverse().find((l) => l.trim().startsWith("{")) ?? out.slice(Math.max(0, out.indexOf("{")));
  let i: Info;
  try {
    i = JSON.parse(line) as Info;
  } catch {
    throw new Error("yt-dlp n'a pas renvoyé les informations de la vidéo (réponse illisible). Réessaie dans un moment, ou mets à jour Rehook.");
  }
  if (!i.id) throw new Error("Aucune vidéo trouvée sur cette page.");
  const platform = (i.extractor_key ?? "web").toLowerCase().replace(/[^a-z0-9]/g, "") || "web";
  const handle = (i.uploader_id ?? i.channel_id ?? i.uploader ?? i.channel ?? platform).replace(/^@/, "").replace(/[^\p{L}\p{N}._-]/gu, "").toLowerCase() || platform;
  const text = [i.title, i.description].filter(Boolean).join(" ");
  return {
    // YouTube : même identifiant que le relevé des chaînes, pour ne pas créer de doublon.
    externalId: (platform === "youtube" ? i.id : `${platform}-${i.id}`).slice(0, 120),
    url: i.webpage_url ?? url,
    caption: (i.title ?? i.description ?? "").slice(0, 500),
    hashtags: [...new Set([...(i.tags ?? []), ...[...text.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => m[1])])].slice(0, 20),
    durationS: i.duration ?? null,
    postedAt: i.timestamp ?? null,
    coverUrl: i.thumbnail ?? null,
    source,
    platform,
    account: { handle, nickname: i.uploader ?? i.channel ?? handle },
    stats: { views: i.view_count ?? 0, likes: i.like_count ?? 0, comments: i.comment_count ?? 0, shares: 0 },
  };
}

/** Télécharge la vidéo en MP4 (H.264 et AAC de préférence, 1080p au plus : ce que CapCut lit sans conversion).
 * Vidéos longues (17/12/2026) : plus de limite de 15 min ni de 1,5 Go (une vidéo d'une heure était coupée en route
 * et ne se chargeait jamais dans le Montage) ; un téléchargement interrompu reprend où il s'était arrêté ; avancement en %. */
export async function downloadGenericVideo(url: string, outFile: string, onPct?: (pct: number) => void): Promise<void> {
  if (!isHttp(url)) throw new Error("Lien non reconnu");
  const tmp = outFile.replace(/\.mp4$/, "") + ".dl.mp4";
  let part = 0;
  let last = -1;
  await run(
    ["--no-playlist", "--no-warnings", "--newline", "--progress-template", "download:PCT %(progress._percent_str)s", "-S", "vcodec:h264,res:1080,acodec:m4a", "--merge-output-format", "mp4", "--max-filesize", "8g", "--continue", "--ffmpeg-location", FFMPEG, "-o", tmp, "--", url],
    4 * 3600_000,
    (l) => {
      if (/Destination:/.test(l)) part++;
      const m = /PCT\s*([\d.]+)%/.exec(l);
      if (!m || !onPct) return;
      // deux fichiers (image puis son) : l'image compte pour 90 %
      const p = part <= 1 ? parseFloat(m[1]) * 0.9 : 90 + parseFloat(m[1]) * 0.1;
      const r = Math.floor(p);
      if (r !== last) onPct((last = r));
    },
  );
  if (!fs.existsSync(tmp) || fs.statSync(tmp).size === 0) throw new Error("fichier vide");
  fs.renameSync(tmp, outFile);
}
