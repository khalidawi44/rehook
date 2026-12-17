// Découper une longue vidéo de paysages en clips pour les vidéos Miftâh (17/12/2026).
// 1. analyse <vidéo> : repère les changements de scène, fait des planches d'images (data\paysages\planche-NN.jpg,
//    20 scènes par planche, 4 colonnes, lues de gauche à droite puis de haut en bas : planche 1 = scènes 1 à 20)
//    et la liste des scènes (data\paysages\scenes.json). Rien n'est coupé.
// 2. couper : lit data\paysages\choix.json (scènes choisies, nom, titre) et crée chaque clip dans le dossier
//    des clips Miftâh (data\public\miftah-clips ou MIFTAH_CLIPS_DIR), sans le son, avec sa fiche .json (source).
//    Fiche source : « <chaîne>, <titre>, libre de droits selon Miftâh ». Jamais le nom de Fabrice.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { FFMPEG, mediaDuration } from "../src/server/media.js";
import { DATA_DIR } from "../src/server/paths.js";
import { CLIPS_DIR } from "../src/server/miftah/index.js";

const OUT = path.join(DATA_DIR, "paysages");
fs.mkdirSync(OUT, { recursive: true });
const say = (s: string) => console.log(s);

function ff(args: string[]): Promise<string> {
  return new Promise((res, rej) => {
    const p = spawn(FFMPEG, ["-hide_banner", ...args], { windowsHide: true });
    let err = "";
    p.stderr.on("data", (d: Buffer) => {
      err += d;
      if (err.length > 4_000_000) err = err.slice(-2_000_000);
    });
    p.on("error", rej);
    p.on("close", (code) => (code === 0 ? res(err) : rej(new Error(err.slice(-800)))));
  });
}

async function analyse(src: string) {
  if (!fs.existsSync(src)) throw new Error("Vidéo introuvable : " + src);
  const dur = (await mediaDuration(src)) ?? 0;
  say(`Analyse de ${src} (${Math.round(dur / 60)} min). Seules les images clés sont lues : quelques minutes.`);
  const log = await ff(["-skip_frame", "nokey", "-i", src, "-an", "-vf", "scale=320:-2,select='gt(scene,0.22)',showinfo", "-vsync", "vfr", "-f", "null", "-"]);
  const cuts = [...log.matchAll(/pts_time:([\d.]+)/g)].map((m) => parseFloat(m[1]));
  const bounds = [0, ...cuts.filter((t) => t > 0.5 && t < dur - 0.5), dur];
  const scenes: { n: number; start: number; end: number }[] = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const start = bounds[i], end = bounds[i + 1];
    if (end - start < 3) continue; // trop court pour un plan
    scenes.push({ n: scenes.length + 1, start: +start.toFixed(2), end: +end.toFixed(2) });
  }
  say(`${scenes.length} scènes de 3 s ou plus.`);
  const tmp = fs.mkdtempSync(path.join(OUT, "tmp-"));
  for (const s of scenes) {
    const t = s.start + Math.min(2, (s.end - s.start) / 2);
    await ff(["-y", "-ss", t.toFixed(2), "-i", src, "-frames:v", "1", "-vf", `scale=384:216:force_original_aspect_ratio=decrease,pad=384:216:(ow-iw)/2:(oh-ih)/2`, "-q:v", "4", path.join(tmp, `${String(s.n).padStart(4, "0")}.jpg`)]).catch((e) => say("  image " + s.n + " : " + (e as Error).message.slice(-300)));
    if (s.n % 20 === 0) say(`  images : ${s.n}/${scenes.length}`);
  }
  for (const f of fs.readdirSync(OUT)) if (/^planche-\d+\.jpg$/.test(f)) fs.rmSync(path.join(OUT, f));
  const files = fs.readdirSync(tmp).filter((f) => f.endsWith(".jpg")).sort();
  for (let k = 0; k * 20 < files.length; k++) {
    const part = files.slice(k * 20, k * 20 + 20);
    const list = path.join(tmp, `l${k}.txt`);
    fs.writeFileSync(list, part.map((f) => `file '${path.join(tmp, f).replace(/\\/g, "/")}'`).join("\n"));
    await ff(["-y", "-f", "concat", "-safe", "0", "-i", list, "-vf", "tile=4x5:padding=4:color=black", "-frames:v", "1", "-q:v", "4", path.join(OUT, `planche-${String(k + 1).padStart(2, "0")}.jpg`)]);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.writeFileSync(path.join(OUT, "scenes.json"), JSON.stringify({ src, duration: dur, scenes }, null, 1));
  say(`Fini : ${Math.ceil(files.length / 20)} planches et scenes.json dans ${OUT}. Dis « analyse finie » à Claude.`);
}

async function couper() {
  const S = JSON.parse(fs.readFileSync(path.join(OUT, "scenes.json"), "utf8")) as { src: string; scenes: { n: number; start: number; end: number }[] };
  const C = JSON.parse(fs.readFileSync(path.join(OUT, "choix.json"), "utf8")) as { source: string; clips: { n: number; name: string; title: string; from?: number; to?: number }[] };
  fs.mkdirSync(CLIPS_DIR, { recursive: true });
  let k = 0;
  for (const c of C.clips) {
    const s = S.scenes.find((x) => x.n === c.n);
    if (!s) continue;
    // Les scènes sont repérées sur les images clés : le début noté arrive un peu après la vraie coupure,
    // et la fin déborde sur la scène suivante. On coupe large (3 s avant), puis on garde le seul plan
    // qui contient le début noté (détection fine des coupures sur le clip).
    const a = c.from ?? Math.max(0, s.start - 3), b = Math.min(c.to ?? s.end, a + 16);
    const out = path.join(CLIPS_DIR, `${c.name}.mp4`);
    if (fs.existsSync(out)) { say(`déjà là : ${c.name}`); continue; }
    const tmp = out.replace(/\.mp4$/, ".tmp.mp4");
    await ff(["-y", "-ss", a.toFixed(2), "-to", b.toFixed(2), "-i", S.src, "-an", "-vf", "scale=-2:1080,fps=30", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", tmp]);
    const target = s.start - a + 0.5;
    const log = await ff(["-i", tmp, "-vf", "select='gt(scene,0.3)',showinfo", "-f", "null", "-"]).catch((e) => String(e));
    const d = (await mediaDuration(tmp)) ?? b - a;
    const cuts = [0, ...[...log.matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1])), d];
    let seg: [number, number] = [0, d];
    for (let i = 0; i < cuts.length - 1; i++) if (cuts[i] <= target && target < cuts[i + 1]) seg = [cuts[i], cuts[i + 1]];
    if (seg[0] > 0 || seg[1] < d) {
      const tmp2 = out.replace(/\.mp4$/, ".tmp2.mp4");
      await ff(["-y", "-ss", (seg[0] + (seg[0] > 0 ? 0.15 : 0)).toFixed(2), "-to", (seg[1] - 0.15).toFixed(2), "-i", tmp, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", tmp2]);
      fs.rmSync(tmp, { force: true });
      fs.renameSync(tmp2, tmp);
    }
    fs.renameSync(tmp, out);
    fs.writeFileSync(out + ".json", JSON.stringify({ title: c.title, source: C.source }));
    say(`clip ${++k}/${C.clips.length} : ${c.name}`);
  }
  say(`Fini : ${k} clips dans ${CLIPS_DIR}. Ils sont dans Rehook, onglet Miftâh, « Mes vidéos ».`);
}

const [cmd, arg] = process.argv.slice(2);
(cmd === "analyse" ? analyse(arg) : cmd === "couper" ? couper() : Promise.reject(new Error("usage : analyse <vidéo> | couper")))
  .catch((e) => { console.error("ERREUR : " + (e as Error).message); process.exitCode = 1; });
