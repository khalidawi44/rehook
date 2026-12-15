import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { localDismiss, localTasks, onLocalTasks } from "../tasks";

type T = { id: string; kind: string; label: string; status: "running" | "done" | "error" | "interrupted"; progress: number; startedAt: number; endedAt?: number | null; error?: string | null; url?: string | null; where?: string | null };

const KIND: Record<string, string> = { envoi: "⬆️ Envoi", import: "🔗 Import", conversion: "🎞️ Mise en place", export: "📤 Export", fusion: "🔗 Fusion", rendu: "🎬 Rendu", son: "🎵 Export son" };
const dur = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")}` : `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`;
};

/** Bouton « 📥 Tâches » : tout ce qui se télécharge, s'envoie, se convertit ou s'exporte, avec une barre qui avance. */
export function TasksButton() {
  const [server, setServer] = useState<T[]>([]);
  const [, force] = useState(0);
  const [open, setOpen] = useState(false);
  const [disk, setDisk] = useState<{ label: string; low: boolean } | null>(null);
  useEffect(() => {
    if (open) void fetch("/api/disk").then((r) => r.json()).then(setDisk).catch(() => {});
  }, [open]);
  const seen = useRef(new Set<string>());
  const loaded = useRef(false);
  useEffect(() => onLocalTasks(() => force((n) => n + 1)), []);
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const r = await fetch("/api/tasks");
        if (r.ok) {
          const list = (await r.json()) as T[];
          // Au premier chargement, ce qui est déjà fini compte comme vu (sauf une tâche coupée par un arrêt de Rehook).
          if (!loaded.current) {
            loaded.current = true;
            list.forEach((t) => t.status !== "running" && t.status !== "interrupted" && seen.current.add(t.id));
          }
          setServer(list);
        }
      } catch {
        // serveur en train de redémarrer
      }
      if (!stop) timer = setTimeout(load, document.hidden ? 15_000 : 2000);
    };
    load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, []);
  const all: T[] = [...localTasks(), ...server].sort((a, b) => (a.status === "running" ? 0 : 1) - (b.status === "running" ? 0 : 1) || b.startedAt - a.startedAt);
  const running = all.filter((t) => t.status === "running");
  const fresh = all.filter((t) => t.status !== "running" && !seen.current.has(t.id));
  // Une tâche qui finit ou échoue ouvre le panneau une fois, pour qu'on la voie.
  useEffect(() => {
    if (fresh.some((t) => t.status === "error" || t.status === "interrupted")) setOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh.map((t) => t.id).join()]);
  const avg = running.length ? running.filter((t) => t.progress >= 0).reduce((a, t) => a + t.progress, 0) / Math.max(1, running.filter((t) => t.progress >= 0).length) : 0;
  const dismiss = (t: T) => {
    if (t.id.startsWith("l")) localDismiss(t.id);
    else void fetch(`/api/tasks/${t.id}/dismiss`, { method: "POST" }).then(() => setServer((s) => s.filter((x) => x.id !== t.id)));
  };
  return (
    <div className="relative">
      <button
        onClick={() => {
          setOpen((o) => !o);
          all.forEach((t) => t.status !== "running" && seen.current.add(t.id));
        }}
        className={`relative rounded-lg border px-3 py-2 text-sm ${running.length ? "border-amber-500 text-amber-300" : "border-zinc-700 hover:bg-zinc-800"}`}
        title="Envois, imports, conversions, exports et fusions en cours"
      >
        📥 <span className="hidden sm:inline">Tâches</span>
        {running.length ? <span className="ml-1 font-semibold">{running.length} · {Math.round(avg * 100)} %</span> : fresh.length ? <span className="ml-1 rounded-full bg-green-500 px-1.5 text-xs font-bold text-black">{fresh.length}</span> : null}
        {running.length ? <span className="absolute bottom-0 left-0 h-0.5 rounded bg-amber-400 transition-all" style={{ width: `${Math.max(4, avg * 100)}%` }} /> : null}
      </button>
      {open ? createPortal(
        <div className="fixed right-3 top-16 z-[2000] max-h-[80vh] w-[min(28rem,94vw)] overflow-auto rounded-xl border border-zinc-700 bg-zinc-950 p-3 shadow-2xl">
          <div className="mb-2 flex items-center gap-2">
            <b className="flex-1">📥 Tâches</b>
            <button onClick={() => setOpen(false)} className="rounded px-2 text-zinc-400 hover:bg-zinc-800">✕</button>
          </div>
          {disk ? <p className={`mb-2 text-xs ${disk.low ? "font-semibold text-red-400" : "text-zinc-400"}`}>💾 Disque de Rehook : {disk.label} libres{disk.low ? " : presque plein, les exports longs vont échouer. Libère de la place." : ""}</p> : null}
          {!all.length ? <p className="text-sm text-zinc-500">Rien en cours. Les envois de vidéos, imports par lien, exports et fusions apparaissent ici, avec leur progression.</p> : null}
          <ul className="space-y-2">
            {all.map((t) => {
              const pct = t.progress >= 0 ? Math.round(t.progress * 100) : null;
              const elapsed = (t.endedAt ?? Date.now()) - t.startedAt;
              const eta = t.status === "running" && t.progress > 0.03 && t.progress < 1 ? (elapsed / t.progress) * (1 - t.progress) : null;
              return (
                <li key={t.id} className="rounded-lg border border-zinc-800 p-2 text-sm">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs text-zinc-400">{KIND[t.kind] ?? t.kind}</div>
                      <div className="truncate font-medium" title={t.label}>{t.label}</div>
                    </div>
                    {t.status !== "running" ? <button onClick={() => dismiss(t)} className="rounded px-1 text-xs text-zinc-500 hover:bg-zinc-800" title="Retirer de la liste">✕</button> : null}
                  </div>
                  {t.status === "running" ? (
                    <>
                      <div className="mt-1 h-2 overflow-hidden rounded bg-zinc-800">
                        {pct === null ? <div className="h-full w-1/3 animate-pulse rounded bg-amber-400" /> : <div className="h-full rounded bg-amber-400 transition-all" style={{ width: `${Math.max(2, pct)}%` }} />}
                      </div>
                      <div className="mt-1 flex text-xs text-zinc-400">
                        <span className="flex-1">{pct === null ? "en cours…" : `${pct} %`} · depuis {dur(elapsed)}</span>
                        {eta !== null ? <span>reste environ {dur(eta)}</span> : null}
                      </div>
                    </>
                  ) : t.status === "done" ? (
                    <div className="mt-1 text-xs text-green-400">
                      ✓ Terminé{t.endedAt ? ` en ${dur(elapsed)}` : ""}
                      {t.error ? <span className="text-amber-300"> ({t.error})</span> : null}
                      {t.where ? <span className="text-zinc-400"> · {t.where}</span> : null}
                      {t.url ? <a href={t.url} target="_blank" rel="noreferrer" className="ml-2 underline">ouvrir</a> : null}
                    </div>
                  ) : (
                    <div className="mt-1 text-xs text-red-400">{t.status === "interrupted" ? "⚠ Interrompue" : "✕ Erreur"} : {t.error}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
