// Mise à jour depuis l'outil : vérification de GitHub, application (git, npm, build)
// et redémarrage du serveur (code de sortie 75 : le lanceur relance aussitôt).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { exec, spawn } from "node:child_process";
import { promisify } from "node:util";
import { ROOT } from "./paths.js";

const execP = promisify(exec);
// Le dépôt git est le dossier de Rehook lui-même (à l'époque où l'outil était un sous-dossier, c'était le parent).
const REPO = fs.existsSync(path.join(ROOT, ".git")) ? ROOT : path.resolve(ROOT, "..");

export type UpdateState = { phase: "idle" | "checking" | "updating" | "restarting" | "error"; log: string[]; available: boolean; uiBuild: string; current: string; remote: string; branch: string; changes: string[]; checkedAt: number | null; error: string | null };

export const updateState: UpdateState = { phase: "idle", log: [], available: false, uiBuild: "", current: "", remote: "", branch: "", changes: [], checkedAt: null, error: null };

try {
  updateState.uiBuild = fs.readFileSync(path.join(ROOT, "dist", ".rehook-build"), "utf8").trim();
} catch {
  updateState.uiBuild = "initial";
}

const log = (l: string) => {
  updateState.log.push(`${new Date().toISOString().slice(11, 19)} ${l}`);
  if (updateState.log.length > 100) updateState.log.shift();
  console.log("[rehook] mise à jour :", l);
};

async function run(cmd: string, cwd = REPO): Promise<string> {
  const { stdout, stderr } = await execP(cmd, { cwd, maxBuffer: 32 * 1024 * 1024, windowsHide: true });
  return (stdout + (stderr ? "\n" + stderr : "")).trim();
}

// Fichiers qui ne touchent pas le programme lui-même : interface, images, documents, version en ligne.
const UI_ONLY = /^(src\/web\/|public\/|docs\/|branding\/|online\/|scripts\/|\.github\/|\.devcontainer\/|\.vscode\/|index\.html$|vite\.config\.ts$|README|CLAUDE\.md$)/;

export function updatable(): boolean {
  // Derrière un serveur Docker, c'est une tâche planifiée qui met à jour. Dans un Codespace, c'est le bouton de l'outil.
  const hosted = process.env.NICHE_BEHIND_PROXY === "1" && process.env.CODESPACES !== "true";
  return fs.existsSync(path.join(REPO, ".git")) && !hosted;
}

export async function checkUpdate(): Promise<UpdateState> {
  if (!updatable()) return updateState;
  if (updateState.phase === "updating" || updateState.phase === "restarting") return updateState;
  updateState.phase = "checking";
  try {
    const branch = (await run("git rev-parse --abbrev-ref HEAD")).split("\n").pop()!.trim();
    await run(`git fetch origin ${branch}`);
    const current = (await run("git rev-parse HEAD")).trim();
    const remote = (await run(`git rev-parse origin/${branch}`)).trim();
    const changes = current !== remote ? (await run(`git log --pretty=format:%s ${current}..origin/${branch}`)).split("\n").filter(Boolean).slice(0, 20) : [];
    Object.assign(updateState, { branch, current, remote, changes, available: current !== remote, checkedAt: Math.floor(Date.now() / 1000), error: null, phase: "idle" });
  } catch (e) {
    updateState.phase = "idle";
    updateState.error = (e as Error).message.slice(0, 300);
  }
  return updateState;
}

export async function applyUpdate(): Promise<void> {
  if (!updatable()) throw new Error("Mise à jour depuis l'outil impossible ici (serveur en conteneur : la mise à jour est automatique chaque heure)");
  if (updateState.phase === "updating" || updateState.phase === "restarting") return;
  updateState.phase = "updating";
  updateState.log = [];
  try {
    const branch = updateState.branch || (await run("git rev-parse --abbrev-ref HEAD")).split("\n").pop()!.trim();
    log(`téléchargement (${branch})`);
    await run(`git fetch origin ${branch}`);
    const lockBefore = fs.readFileSync(path.join(ROOT, "package-lock.json"));
    const before = (await run("git rev-parse HEAD")).trim();
    await run(`git reset --hard origin/${branch}`);
    const head = (await run("git rev-parse HEAD")).trim();
    // Si seuls l'interface ou des documents ont changé, le programme n'a pas besoin de redémarrer.
    const changed = before === head ? [] : (await run(`git diff --name-only ${before} ${head}`)).split("\n").map((f) => f.trim()).filter(Boolean);
    const uiOnly = changed.length > 0 && changed.every((f) => UI_ONLY.test(f));
    log(`code à jour : ${head.slice(0, 7)}`);
    const lockAfter = fs.readFileSync(path.join(ROOT, "package-lock.json"));
    const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
    if (!lockBefore.equals(lockAfter) || !fs.existsSync(path.join(ROOT, "node_modules"))) {
      log("installation des modules (une minute)");
      await run(`${npmCmd} install --no-audit --no-fund`, ROOT);
    }
    const lockHash = crypto.createHash("sha256").update(lockAfter).digest("hex").toUpperCase();
    fs.writeFileSync(path.join(ROOT, "node_modules", ".rehook-lock"), lockHash);
    log("construction de l'interface");
    await run(`${npmCmd} run build`, ROOT);
    fs.mkdirSync(path.join(ROOT, "dist"), { recursive: true });
    fs.writeFileSync(path.join(ROOT, "dist", ".rehook-build"), head);
    if (uiOnly) {
      log("interface à jour, sans redémarrage du programme");
      Object.assign(updateState, { phase: "idle", available: false, current: head, remote: head, changes: [], uiBuild: head });
      return;
    }
    log("redémarrage");
    updateState.phase = "restarting";
    updateState.available = false;
    if (process.platform === "win32" && fs.existsSync(path.join(ROOT, "launch.ps1"))) {
      // Windows : le serveur relance lui-même le lanceur (fichier à jour sur le disque), détaché,
      // puis s'arrête. Ne dépend pas du code de sortie, que PowerShell ne récupère pas toujours.
      const child = spawn(
        "cmd.exe",
        ["/c", "start", "", "/min", "powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", path.join(ROOT, "launch.ps1")],
        { cwd: ROOT, detached: true, stdio: "ignore", windowsHide: true, env: { ...process.env, NICHE_RESTART: "1" } },
      );
      child.unref();
      setTimeout(() => process.exit(0), 800);
    } else {
      // Docker (restart: unless-stopped) ou lancement manuel : code 75 = à relancer.
      setTimeout(() => process.exit(75), 800);
    }
  } catch (e) {
    updateState.phase = "error";
    updateState.error = (e as Error).message.slice(0, 500);
    log("erreur : " + updateState.error);
    throw e;
  }
}

async function pendingUiOnly(): Promise<boolean> {
  try {
    const files = (await run(`git diff --name-only HEAD origin/${updateState.branch}`)).split("\n").map((f) => f.trim()).filter(Boolean);
    return files.length > 0 && files.every((f) => UI_ONLY.test(f));
  } catch {
    return false;
  }
}

/** Mise à jour automatique : activée par défaut, `NICHE_AUTO_UPDATE=0` dans .env pour la couper. */
export function autoUpdateEnabled(): boolean {
  return updatable() && process.env.NICHE_AUTO_UPDATE !== "0";
}

/**
 * Vérification toutes les 5 minutes. Si une nouvelle version existe et que rien n'est en cours
 * (rendu, export, relevé), elle s'installe toute seule et Rehook redémarre.
 */
export function scheduleUpdateChecks(isBusy: () => boolean = () => false) {
  if (!updatable()) return;
  const tick = async () => {
    try {
      await checkUpdate();
      // Une mise à jour de l'interface seule ne coupe rien : elle passe même pendant un relevé ou un export.
      if (updateState.available && autoUpdateEnabled() && updateState.phase === "idle" && (!isBusy() || (await pendingUiOnly()))) {
        console.log("[rehook] nouvelle version : mise à jour automatique");
        await applyUpdate();
      }
    } catch {
      // hors ligne ou dépôt indisponible : on réessaiera
    }
  };
  setTimeout(tick, 20_000).unref();
  setInterval(tick, 5 * 60_000).unref();
}
