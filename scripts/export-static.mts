// Fabrique la version en ligne (GitHub Pages) : lance le vrai serveur, relève les vidéos (YouTube),
// puis enregistre les réponses de l'API en fichiers dans dist/static-api. Aucune clé, aucun secret.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST = path.join(ROOT, "dist");
const OUT = path.join(DIST, "static-api");
const PORT = 3099;
const base = `http://127.0.0.1:${PORT}`;

if (!fs.existsSync(path.join(DIST, "index.html"))) throw new Error("dist/index.html absent : lancer npm run build d'abord");

const server = spawn("npx", ["tsx", "src/server/index.ts"], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), NICHE_DISCOVERY: "none", NICHE_NO_DEMO: "1", NICHE_AUTO_UPDATE: "0", NICHE_BEHIND_PROXY: "1", NICHE_PASSWORD: "", NICHE_NO_OPEN: "1" },
  stdio: "inherit",
  detached: true,
});
const stop = () => { try { if (server.pid) process.kill(-server.pid, "SIGTERM"); } catch { /* déjà arrêté */ } };
process.on("exit", stop);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const get = async <T,>(url: string): Promise<T> => {
  const r = await fetch(base + url);
  if (!r.ok) throw new Error(`${url} : ${r.status}`);
  return (await r.json()) as T;
};
type Stats = { run: { running: boolean; step?: string }; total: number };

for (let i = 0; ; i++) {
  try { await get("/api/stats"); break; } catch { if (i > 90) throw new Error("le serveur ne démarre pas"); await sleep(1000); }
}
const idle = async () => {
  for (let i = 0; i < 300; i++) {
    const s = await get<Stats>("/api/stats");
    if (!s.run.running) return s;
    await sleep(2000);
  }
  return get<Stats>("/api/stats");
};
// Au premier démarrage le pack se charge en arrière-plan : on relance le relevé tant qu'il n'y a rien.
let total = 0;
for (let essai = 0; essai < 8 && total === 0; essai++) {
  await sleep(essai ? 10_000 : 5000);
  await idle();
  await fetch(base + "/api/refresh", { method: "POST" }).catch(() => {});
  await sleep(4000);
  total = (await idle()).total;
}
if (total === 0) {
  stop();
  console.error("export : aucune vidéo relevée, on garde la page déjà en ligne");
  process.exit(1);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
// Les miniatures deviennent des chemins relatifs (le site vit dans un sous-dossier).
const rel = (v: unknown) => JSON.stringify(v).replaceAll('"/covers/', '"covers/');

// Les chaînes de la version en ligne sont listées dans online/chaines.json (nom + pack de comptes vérifiés).
type Ch = { id: string; name: string };
type ChList = { channels: Ch[]; active: string };
const post = async <T,>(url: string, body: unknown = {}): Promise<T> => {
  const r = await fetch(base + url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${url} : ${r.status}`);
  return (await r.json()) as T;
};
const wanted = JSON.parse(fs.readFileSync(path.join(ROOT, "online", "chaines.json"), "utf8")) as { name: string; pack?: string; youtube?: string[] }[];
let list = await get<ChList>("/api/channels");
for (const w of wanted) {
  if (list.channels.some((c) => c.name === w.name)) continue;
  await idle();
  list = await post<ChList>("/api/channels", { name: w.name, pack: w.pack ?? "" });
  console.log(`export : chaîne « ${w.name} » créée`);
}
const online = list.channels.filter((c) => wanted.some((w) => w.name === c.name));
let totalVideos = 0;
for (const ch of online) {
  await idle();
  await post(`/api/channels/${encodeURIComponent(ch.id)}/activate`);
  // Chaînes YouTube ajoutées depuis la page : suivies ici (sans effet si elles le sont déjà).
  for (const link of wanted.find((w) => w.name === ch.name)?.youtube ?? []) {
    if (!/^https:\/\/(www\.|m\.)?youtube\.com\//i.test(link)) continue;
    await post("/api/accounts", { handle: link }).catch((e: Error) => console.warn(`export : ${link} : ${e.message}`));
  }
  await post("/api/refresh").catch(() => {});
  await sleep(4000);
  await idle();
  const dir = path.join(OUT, ch.id);
  fs.mkdirSync(dir, { recursive: true });
  const save = (name: string, v: unknown) => fs.writeFileSync(path.join(dir, `${name}.json`), rel(v));
  type Card = { id: number };
  const videos = await get<Card[]>("/api/videos?period=all&view=all&sort=recent");
  save("videos", videos);
  totalVideos += videos.length;
  const snapshots: Record<string, unknown[]> = {};
  for (const v of videos) {
    const d = await get<{ snapshots?: unknown[] }>(`/api/videos/${v.id}`).catch(() => ({ snapshots: [] }));
    if (d.snapshots?.length) snapshots[String(v.id)] = d.snapshots;
  }
  save("snapshots", snapshots);
  const stats = await get<Record<string, unknown>>("/api/stats");
  save("stats", {
    ...stats,
    run: { ...(stats.run as object), running: false },
    update: { available: false, phase: "idle", changes: [], error: null, log: [] },
    providers: { ...(stats.providers as object), updatable: false, anthropic: true },
  });
  for (const [name, url] of [
    ["accounts", "/api/accounts"],
    ["settings", "/api/settings"],
    ["alerts", "/api/alerts"],
    ["packs", "/api/packs"],
    ["trends-1", "/api/trends?days=1"],
    ["trends-3", "/api/trends?days=3"],
    ["trends-7", "/api/trends?days=7"],
  ] as const) {
    save(name, await get(url).catch((e: Error) => { console.warn(`export : ${e.message}`); return name.startsWith("trends") ? {} : []; }));
  }
  console.log(`export : chaîne « ${ch.name} » : ${videos.length} vidéo(s)`);
}
fs.writeFileSync(path.join(OUT, "channels.json"), JSON.stringify({ channels: online, active: online[0]?.id ?? "" }));
// On laisse la base sur la première chaîne, comme au départ.
if (online[0]) await post(`/api/channels/${encodeURIComponent(online[0].id)}/activate`).catch(() => {});
const videos = { length: totalVideos };
stop();

const copyDir = (from: string, to: string) => { if (fs.existsSync(from)) fs.cpSync(from, to, { recursive: true }); };
copyDir(path.join(ROOT, "data", "covers"), path.join(DIST, "covers"));
copyDir(path.join(ROOT, "data", "public", "fonts"), path.join(DIST, "public", "fonts"));
// Polices : chemin relatif à la feuille de style.
for (const f of fs.readdirSync(path.join(DIST, "assets")).filter((x) => x.endsWith(".css"))) {
  const p = path.join(DIST, "assets", f);
  fs.writeFileSync(p, fs.readFileSync(p, "utf8").replaceAll("url(/public/fonts/", "url(../public/fonts/").replaceAll('url("/public/fonts/', 'url("../public/fonts/'));
}
const indexPath = path.join(DIST, "index.html");
let html = fs.readFileSync(indexPath, "utf8");
if (!html.includes("REHOOK_STATIC")) html = html.replace("<head>", "<head>\n    <script>window.REHOOK_STATIC=true</script>");
fs.writeFileSync(indexPath, html);
fs.writeFileSync(path.join(DIST, ".nojekyll"), "");
console.log(`export : ${videos.length} vidéos, publiées dans dist/`);
process.exit(0);
