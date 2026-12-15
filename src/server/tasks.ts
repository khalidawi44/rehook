// Centre des tâches : tout ce qui prend du temps (envoi d'une vidéo, import par lien, conversion, export,
// fusion, rendu du Studio), avec sa progression, au même endroit (bouton « 📥 Tâches » en haut de Rehook).
// Les tâches en cours sont notées sur le disque : si Rehook s'arrête pendant l'une d'elles, elle réapparaît
// au redémarrage comme « interrompue », au lieu de disparaître sans laisser de trace.
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./paths.js";

export type TaskKind = "envoi" | "import" | "conversion" | "export" | "fusion" | "rendu" | "son";
export type Task = {
  id: string;
  kind: TaskKind;
  label: string;
  status: "running" | "done" | "error" | "interrupted";
  /** 0 à 1, ou -1 quand la durée n'est pas connue (barre animée). */
  progress: number;
  startedAt: number;
  endedAt?: number | null;
  error?: string | null;
  /** Fichier obtenu, à ouvrir depuis Rehook. */
  url?: string | null;
  /** Où le trouver dans Rehook ou sur le PC. */
  where?: string | null;
};

const FILE = path.join(DATA_DIR, "taches-en-cours.json");
const manual = new Map<string, Task>();
const sources: (() => Task[])[] = [];
const dismissed = new Set<string>();
let interrupted: Task[] = [];

// Au démarrage : ce qui tournait au dernier arrêt a été coupé.
try {
  const prev = JSON.parse(fs.readFileSync(FILE, "utf8")) as Task[];
  interrupted = prev.map((t) => ({ ...t, status: "interrupted" as const, endedAt: Date.now(), error: "Rehook s'est arrêté pendant cette tâche (mise à jour ou fermeture). Elle n'a pas abouti : relance-la." }));
  fs.rmSync(FILE, { force: true });
} catch {
  // pas de fichier : rien n'était en cours
}

export function registerTaskSource(fn: () => Task[]) {
  sources.push(fn);
}

export function taskStart(kind: TaskKind, label: string, where?: string): Task {
  const t: Task = { id: `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, kind, label, status: "running", progress: -1, startedAt: Date.now(), where: where ?? null };
  manual.set(t.id, t);
  return t;
}
export function taskEnd(t: Task, patch: Partial<Task> = {}) {
  Object.assign(t, { status: "done", progress: 1, endedAt: Date.now() }, patch);
}
export function taskFail(t: Task, error: string) {
  Object.assign(t, { status: "error", endedAt: Date.now(), error: error.slice(0, 300) });
}

export function listTasks(): Task[] {
  const all = [...manual.values()];
  for (const s of sources) {
    try {
      all.push(...s());
    } catch {
      // une source en panne ne doit pas cacher les autres
    }
  }
  all.push(...interrupted);
  const dayAgo = Date.now() - 24 * 3600_000;
  return all
    .filter((t) => !dismissed.has(t.id) && (t.status === "running" || (t.endedAt ?? t.startedAt) > dayAgo))
    .sort((a, b) => (a.status === "running" ? 0 : 1) - (b.status === "running" ? 0 : 1) || b.startedAt - a.startedAt)
    .slice(0, 50);
}

export const tasksRunning = () => listTasks().some((t) => t.status === "running");

export function dismissTask(id: string) {
  dismissed.add(id);
  interrupted = interrupted.filter((t) => t.id !== id);
  const m = manual.get(id);
  if (m && m.status !== "running") manual.delete(id);
}

// Les tâches en cours sont notées toutes les 3 s (pour les retrouver après un arrêt).
setInterval(() => {
  const running = listTasks().filter((t) => t.status === "running");
  try {
    if (running.length) fs.writeFileSync(FILE, JSON.stringify(running));
    else fs.rmSync(FILE, { force: true });
  } catch {
    // disque plein ou dossier absent : pas grave
  }
}, 3000).unref();
