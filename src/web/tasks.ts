// Tâches suivies côté navigateur (envoi d'un fichier depuis le PC ou le téléphone, avant que le serveur ne le
// reçoive en entier). Le bouton « 📥 Tâches » les mélange à celles du serveur.
export type LocalTask = { id: string; kind: "envoi"; label: string; status: "running" | "done" | "error"; progress: number; startedAt: number; endedAt?: number | null; error?: string | null; where?: string | null; url?: string | null };

let list: LocalTask[] = [];
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export const localTasks = () => list;
export function onLocalTasks(f: () => void) {
  subs.add(f);
  return () => void subs.delete(f);
}
export function localStart(label: string, where: string): LocalTask {
  const t: LocalTask = { id: `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, kind: "envoi", label, status: "running", progress: 0, startedAt: Date.now(), where };
  list = [t, ...list];
  emit();
  return t;
}
export function localUpdate(t: LocalTask, patch: Partial<LocalTask>) {
  list = list.map((x) => (x.id === t.id ? Object.assign(t, patch) : x));
  emit();
}
export function localDismiss(id: string) {
  list = list.filter((x) => x.id !== id);
  emit();
}
