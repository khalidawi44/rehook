// Import d'une vidéo par son lien (version en ligne) : lance le serveur, importe le lien, enregistre le fichier d'origine.
// Usage : tsx scripts/import-video.mts <lien> <fichier.mp4>. En cas d'échec, écrit la raison dans <fichier>.txt.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [url, out] = process.argv.slice(2);
if (!url || !out) throw new Error("usage : import-video.mts <lien> <fichier.mp4>");
const ROOT = path.resolve(import.meta.dirname, "..");
const PORT = 3098;
const base = `http://127.0.0.1:${PORT}`;
const server = spawn("npx", ["tsx", "src/server/index.ts"], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), NICHE_DISCOVERY: "none", NICHE_NO_DEMO: "1", NICHE_AUTO_UPDATE: "0", NICHE_BEHIND_PROXY: "1", NICHE_PASSWORD: "" },
  stdio: "inherit",
  detached: true,
});
const stop = () => { try { if (server.pid) process.kill(-server.pid, "SIGTERM"); } catch { /* déjà arrêté */ } };
process.on("exit", stop);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(path.dirname(out), { recursive: true });
const fail = (msg: string) => {
  fs.writeFileSync(out.replace(/\.mp4$/, ".txt"), msg);
  console.error("import : " + msg);
  stop();
  process.exit(0);
};
try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(base + "/api/stats")).ok) break; } catch { /* pas encore prêt */ }
    if (i > 90) throw new Error("le serveur ne démarre pas");
    await sleep(1000);
  }
  const r = await fetch(base + "/api/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: url }) });
  const j = (await r.json()) as { ids?: number[]; errors?: string[]; error?: string };
  if (!j.ids?.length) fail(j.errors?.[0] ?? j.error ?? "Lien non reconnu");
  const m = await fetch(`${base}/api/videos/${j.ids![0]}/media?download=1`);
  if (!m.ok) fail(((await m.json().catch(() => ({}))) as { error?: string }).error ?? `Fichier refusé (${m.status})`);
  fs.writeFileSync(out, Buffer.from(await m.arrayBuffer()));
  console.log(`import : ${out} (${Math.round(fs.statSync(out).size / 1024)} ko)`);
  stop();
  process.exit(0);
} catch (e) {
  fail((e as Error).message);
}
