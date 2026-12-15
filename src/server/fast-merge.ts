// Fusion rapide de deux morceaux (Montage, « 🔗 Fusionner avec le suivant »).
// Idée : ne réencoder que ce qui doit l'être. Le gros des deux vidéos est recopié tel quel (sans perte, en
// secondes) ; seuls sont réencodés le petit bout avant la première image clé de chaque morceau (pour couper
// pile au bon endroit) et la zone du fondu s'il y en a un (quelques secondes).
// Possible seulement si les deux vidéos ont le même format (codec H.264, taille, cadence, son AAC) et si les
// morceaux n'ont aucun effet ni gomme. Sinon : réencodage complet, sur la carte graphique si elle le permet.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { FFMPEG, FFPROBE } from "./media.js";

const execFileP = promisify(execFile);

type Probe = { v: string; profile: string; w: number; h: number; fps: string; pix: string; a: string | null; sr: number; ch: number };
export type PlainClip = {
  inS: number;
  outS: number;
  mute?: boolean;
  volume?: number;
  speed?: number;
  effects?: unknown[];
  reverse?: boolean;
  rotate?: number;
  flipH?: boolean;
  flipV?: boolean;
  adjust?: unknown;
  zoom?: unknown;
  freeze?: unknown;
  audio?: unknown;
  chroma?: unknown;
  mask?: string;
  erase?: string | null;
  erases?: unknown[];
  smartCrop?: boolean;
};

/** Le morceau n'a aucune retouche : on peut le recopier sans le réencoder. */
export function isPlain(c: PlainClip): boolean {
  return (
    !c.mute &&
    (c.volume ?? 1) === 1 &&
    (c.speed ?? 1) === 1 &&
    !(c.effects ?? []).length &&
    !c.reverse &&
    !c.rotate &&
    !c.flipH &&
    !c.flipV &&
    !c.adjust &&
    !c.zoom &&
    !c.freeze &&
    !c.audio &&
    !c.chroma &&
    (!c.mask || c.mask === "none") &&
    !c.erase &&
    !(c.erases ?? []).length &&
    !c.smartCrop
  );
}

async function probe(file: string): Promise<Probe | null> {
  try {
    const { stdout } = await execFileP(FFPROBE, ["-v", "error", "-show_entries", "stream=codec_type,codec_name,profile,width,height,r_frame_rate,pix_fmt,sample_rate,channels", "-of", "json", file]);
    const st = (JSON.parse(stdout).streams ?? []) as Record<string, string | number>[];
    const v = st.find((s) => s.codec_type === "video");
    const a = st.find((s) => s.codec_type === "audio");
    if (!v) return null;
    return { v: String(v.codec_name), profile: String(v.profile ?? ""), w: Number(v.width), h: Number(v.height), fps: String(v.r_frame_rate), pix: String(v.pix_fmt), a: a ? String(a.codec_name) : null, sr: Number(a?.sample_rate ?? 0), ch: Number(a?.channels ?? 0) };
  } catch {
    return null;
  }
}

/** Images clés entre a et b (secondes). */
async function keyframes(file: string, a: number, b: number): Promise<number[]> {
  const { stdout } = await execFileP(FFPROBE, ["-v", "error", "-select_streams", "v:0", "-skip_frame", "nokey", "-read_intervals", `${Math.max(0, a - 1).toFixed(3)}%${(b + 1).toFixed(3)}`, "-show_entries", "frame=best_effort_timestamp_time", "-of", "csv=p=0", file], { maxBuffer: 16 * 1024 * 1024 });
  return stdout
    .split(/\s+/)
    .map((l) => parseFloat(l))
    .filter((t) => Number.isFinite(t) && t >= a - 0.0005 && t <= b);
}

const ff = (args: string[], cwd: string) =>
  execFileP(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args], { cwd, maxBuffer: 16 * 1024 * 1024 }).catch((e: { stderr?: string; message: string }) => {
    throw new Error(`ffmpeg : ${(e.stderr || e.message).slice(-400)} ${JSON.stringify({ code: (e as { code?: unknown }).code, signal: (e as { signal?: unknown }).signal })}`);
  });

export type FastResult = { file: string; reencodedS: number; copiedS: number };

/**
 * Fusion rapide. Rend null si ce n'est pas possible (formats différents, retouches) : on passe alors au réencodage.
 * join : fondu à la jonction (type xfade et durée), ou null pour une coupe franche.
 */
export async function fastMerge(
  parts: { file: string; clip: PlainClip }[],
  join: { type: string; d: number } | null,
  workDir: string,
  outFile: string,
  onProgress: (p: number) => void,
): Promise<FastResult | null> {
  if (parts.length !== 2 || !parts.every((p) => isPlain(p.clip))) return null;
  const [pa, pb] = await Promise.all(parts.map((p) => probe(p.file)));
  if (!pa || !pb) return null;
  const same = pa.v === "h264" && pb.v === "h264" && pa.w === pb.w && pa.h === pb.h && pa.fps === pb.fps && pa.pix === pb.pix && pa.a === pb.a && pa.sr === pb.sr && pa.ch === pb.ch && (pa.a === null || pa.a === "aac");
  if (!same) return null;
  const withAudio = pa.a !== null;
  const prof = /baseline/i.test(pa.profile) ? "baseline" : /main/i.test(pa.profile) ? "main" : "high";
  const venc = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-profile:v", prof, "-pix_fmt", pa.pix, "-r", pa.fps];
  const aenc = withAudio ? ["-c:a", "aac", "-b:a", "192k", "-ar", String(pa.sr), "-ac", String(pa.ch)] : ["-an"];
  const ts = ["-bsf:v", "h264_mp4toannexb", "-f", "mpegts", "-muxdelay", "0", "-muxpreload", "0"];
  const tmp = fs.mkdtempSync(path.join(workDir, "fusion-"));
  const segs: string[] = [];
  let reenc = 0;
  let copied = 0;
  const totalLen = parts[0].clip.outS - parts[0].clip.inS + parts[1].clip.outS - parts[1].clip.inS;
  const tick = () => onProgress(Math.min(0.97, (reenc * 20 + copied) / Math.max(1, totalLen + reenc * 19)));
  const seg = () => path.join(tmp, `s${segs.length}.ts`);

  /** Réencode [a, b] d'un fichier. */
  const encode = async (file: string, a: number, b: number) => {
    const out = seg();
    await ff(["-ss", a.toFixed(4), "-i", file, "-t", (b - a).toFixed(4), ...venc, ...aenc, ...ts, out], tmp);
    segs.push(out);
    reenc += b - a;
    tick();
  };
  /** Recopie [k, b] d'un fichier, k étant une image clé. */
  const copy = async (file: string, k: number, b: number) => {
    const out = seg();
    await ff(["-ss", (k + 0.001).toFixed(4), "-i", file, "-t", (b - k).toFixed(4), "-c", "copy", ...(withAudio ? [] : ["-an"]), ...ts, out], tmp);
    segs.push(out);
    copied += b - k;
    tick();
  };
  /** Un morceau [a, b] : petit bout réencodé jusqu'à la première image clé, puis tout le reste recopié. */
  const piece = async (file: string, a: number, b: number) => {
    if (b - a < 0.05) return;
    const k = (await keyframes(file, a, b)).find((t) => t >= a - 0.0005 && t < b - 0.3);
    if (k === undefined) return encode(file, a, b);
    if (k - a > 0.02) await encode(file, a, k);
    await copy(file, k, b);
  };

  try {
    const A = parts[0];
    const B = parts[1];
    if (!join) {
      await piece(A.file, A.clip.inS, A.clip.outS);
      await piece(B.file, B.clip.inS, B.clip.outS);
    } else {
      const d = join.d;
      // A jusqu'au début du fondu, puis la zone du fondu réencodée (fin de A mêlée au début de B, jusqu'à une image clé de B), puis le reste de B recopié.
      await piece(A.file, A.clip.inS, A.clip.outS - d);
      const kb = (await keyframes(B.file, B.clip.inS + d, B.clip.outS)).find((t) => t >= B.clip.inS + d && t < B.clip.outS - 0.3);
      const bEnd = kb ?? B.clip.outS;
      const out = seg();
      const fc = [
        `[0:v]settb=AVTB,fps=${pa.fps},format=${pa.pix}[x]`,
        `[1:v]settb=AVTB,fps=${pa.fps},format=${pa.pix}[y]`,
        `[x][y]xfade=transition=${join.type}:duration=${d}:offset=0[v]`,
        ...(withAudio ? [`[0:a][1:a]acrossfade=d=${d}[a]`] : []),
      ].join(";");
      await ff(["-ss", (A.clip.outS - d).toFixed(4), "-t", d.toFixed(4), "-i", A.file, "-ss", B.clip.inS.toFixed(4), "-t", (bEnd - B.clip.inS).toFixed(4), "-i", B.file, "-filter_complex", fc, "-map", "[v]", ...(withAudio ? ["-map", "[a]"] : []), ...venc, ...aenc, ...ts, out], tmp);
      segs.push(out);
      reenc += bEnd - B.clip.inS + d;
      tick();
      if (kb !== undefined) await copy(B.file, kb, B.clip.outS);
    }
    const list = path.join(tmp, "liste.txt");
    fs.writeFileSync(list, segs.map((s) => `file '${path.basename(s)}'`).join("\n"));
    await ff(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", ...(withAudio ? ["-bsf:a", "aac_adtstoasc"] : []), "-movflags", "+faststart", outFile], tmp);
    onProgress(0.98);
    return { file: outFile, reencodedS: reenc, copiedS: copied };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

let hwCache: string[] | null | undefined;
/** Encodeur matériel disponible (carte graphique NVIDIA, Intel ou AMD), sinon null. Testé une fois. */
export async function hardwareEncoder(): Promise<string[] | null> {
  if (hwCache !== undefined) return hwCache;
  const tries: string[][] = [
    ["-c:v", "h264_nvenc", "-preset", "p4", "-rc", "vbr", "-cq", "20", "-b:v", "0"],
    ["-c:v", "h264_qsv", "-global_quality", "20"],
    ["-c:v", "h264_amf", "-quality", "speed", "-rc", "cqp", "-qp_i", "19", "-qp_p", "21"],
  ];
  for (const enc of tries) {
    try {
      await execFileP(FFMPEG, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=black:s=256x256:r=30:d=0.5", ...enc, "-pix_fmt", "yuv420p", "-f", "null", "-"], { timeout: 15000 });
      hwCache = enc;
      return enc;
    } catch {
      // pas cette carte
    }
  }
  hwCache = null;
  return null;
}
