import React, { useCallback, useEffect, useRef, useState } from "react";
import { sendToMontage } from "../montageQueue";
import { inputCls } from "./Modal";

// Avatars parlants : un visage filmé (ou une photo) dit une voix du Labo ou un son du PC.
// Seule la bouche est refaite ; clignements et mouvements de tête viennent de la vraie vidéo.

type Visage = { id: string; nom: string; personne: string; accordLe: number; video: boolean; durationS: number };
type Son = { kind: "voix" | "musique"; file: string; label: string; url: string };
type Job = { id: number; kind: "installation" | "creation"; status: "en cours" | "terminé" | "erreur"; progress: number; step: string; error?: string; result?: { captureId: string; url: string; name: string; durationS: number } };
type Etat = { moteurVoix: boolean; pret: boolean; dossier: string; visages: Visage[]; sons: Son[]; jobs: Job[] };

const j = async <T,>(url: string, init?: RequestInit): Promise<T> => {
  const r = await fetch(url, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `Erreur ${r.status}`);
  return body as T;
};
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export const AvatarPanel: React.FC<{ notify: (m: string) => void }> = ({ notify }) => {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [sel, setSel] = useState("");
  const [son, setSon] = useState("");
  const [fichierSon, setFichierSon] = useState<File | null>(null);
  const [nom, setNom] = useState("");
  const [personne, setPersonne] = useState("");
  const [accord, setAccord] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => j<Etat>("/api/avatar/etat").then(setEtat).catch(() => {}), []);
  useEffect(() => {
    load();
  }, [load]);
  // Suivi de la tâche en cours (installation ou création).
  useEffect(() => {
    const running = job?.status === "en cours" ? job : etat?.jobs.find((x) => x.status === "en cours");
    if (!running) return;
    const t = setInterval(async () => {
      try {
        const n = await j<Job>(`/api/avatar/jobs/${running.id}`);
        setJob(n);
        if (n.status !== "en cours") {
          clearInterval(t);
          load();
          notify(n.status === "terminé" ? (n.kind === "creation" ? "Avatar prêt : il est aussi dans le Montage, onglet Enregistrements." : "Moteur d'avatar installé.") : `Échec : ${n.error}`);
        }
      } catch {
        // Rehook redémarre peut-être : on réessaie au tour suivant
      }
    }, 1200);
    return () => clearInterval(t);
  }, [job, etat, load, notify]);

  const installer = async () => {
    try {
      const r = await j<{ id?: number; deja?: boolean }>("/api/avatar/installer", { method: "POST" });
      if (r.id) setJob({ id: r.id, kind: "installation", status: "en cours", progress: 0, step: "Préparation" });
      else load();
    } catch (e) {
      notify((e as Error).message);
    }
  };
  const ajouter = async (f: File | undefined) => {
    if (!f) return;
    if (!personne.trim()) return notify("Indique le nom de la personne filmée.");
    if (!accord) return notify("Coche la case : il faut l'accord de la personne.");
    setEnvoi(true);
    try {
      const q = new URLSearchParams({ nom: nom || f.name.replace(/\.[^.]+$/, ""), personne, accord: "1", type: f.type || "video/mp4" });
      const r = await j<{ visage: Visage }>(`/api/avatar/visages?${q}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: f });
      notify(`Visage « ${r.visage.nom} » ajouté.`);
      setSel(r.visage.id);
      setNom("");
      setPersonne("");
      setAccord(false);
      load();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setEnvoi(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const retirer = async (v: Visage) => {
    if (!confirm(`Retirer le visage « ${v.nom} » de Rehook ?`)) return;
    await j(`/api/avatar/visages/${v.id}`, { method: "DELETE" }).catch((e: Error) => notify(e.message));
    if (sel === v.id) setSel("");
    load();
  };
  const creer = async () => {
    if (!sel) return notify("Choisis d'abord un visage.");
    try {
      let r: { id: number };
      if (fichierSon) {
        r = await j(`/api/avatar/creer-fichier?${new URLSearchParams({ visage: sel, nom: fichierSon.name })}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: fichierSon });
      } else {
        const s = etat?.sons.find((x) => `${x.kind}:${x.file}` === son);
        if (!s) return notify("Choisis une voix ou un son.");
        r = await j("/api/avatar/creer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ visage: sel, son: { kind: s.kind, file: s.file } }) });
      }
      setJob({ id: r.id, kind: "creation", status: "en cours", progress: 0, step: "Préparation" });
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const enCours = job?.status === "en cours";
  const fini = job?.kind === "creation" && job.status === "terminé" ? job.result : null;
  const sonChoisi = etat?.sons.find((x) => `${x.kind}:${x.file}` === son);

  return (
    <div className="mx-auto max-w-4xl space-y-4 sm:pt-4">
      <div>
        <h2 className="text-lg font-semibold">🧑 Avatars parlants</h2>
        <p className="text-sm text-zinc-400">Un visage filmé dit le texte d'une voix. Rehook ne refait que la bouche : les clignements et les petits mouvements de tête sont ceux de ta vidéo.</p>
      </div>

      {etat && !etat.pret ? (
        <section className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          <div className="font-semibold text-amber-200">Moteur d'avatar à installer (une seule fois)</div>
          {!etat.moteurVoix ? (
            <p className="text-zinc-200">Il s'appuie sur le moteur de voix : installe-le d'abord dans l'onglet « 🗣️ Voix », puis reviens ici.</p>
          ) : (
            <>
              <p className="text-zinc-300">Environ 450 Mo à télécharger, rangés dans {etat.dossier}. Tout le calcul se fait ensuite sur ce PC.</p>
              <button onClick={installer} disabled={enCours} className="rounded-lg bg-green-500 px-4 py-2 font-semibold text-black disabled:opacity-50">Installer le moteur d'avatar</button>
            </>
          )}
        </section>
      ) : null}

      {job && (enCours || job.status === "erreur") ? (
        <section className="rounded-xl border border-zinc-700 p-3 text-sm">
          <div className="flex justify-between">
            <span>{job.status === "erreur" ? `Échec : ${job.error}` : job.step}</span>
            {enCours ? <span>{Math.round(job.progress * 100)} %</span> : null}
          </div>
          {enCours ? <div className="mt-2 h-2 overflow-hidden rounded bg-zinc-800"><div className="h-full bg-green-500 transition-all" style={{ width: `${job.progress * 100}%` }} /></div> : null}
        </section>
      ) : null}

      <section className="space-y-3 rounded-xl border border-zinc-800 p-3">
        <h3 className="font-semibold">1. Mes visages</h3>
        <div className="rounded-lg bg-zinc-900 p-3 text-xs text-zinc-300">
          <b>Pour un bon résultat</b>, filme 10 à 20 secondes : la personne de face, bouche fermée, qui regarde l'objectif, bien éclairée, sans main ni micro devant la bouche. Elle peut cligner des yeux et bouger un peu la tête, c'est ce qui rendra l'avatar vivant. Une photo marche aussi, mais le visage restera immobile.
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <input value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Nom de ce visage (ex. Présentateur)" className={inputCls} />
          <input value={personne} onChange={(e) => setPersonne(e.target.value)} placeholder="Nom de la personne filmée" className={inputCls} />
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={accord} onChange={(e) => setAccord(e.target.checked)} className="mt-1 accent-green-500" />
          <span>Cette personne m'a donné son accord pour que son visage serve d'avatar et dise des textes qu'elle n'a pas prononcés.</span>
        </label>
        <input ref={fileRef} type="file" accept="video/*,image/*" className="hidden" onChange={(e) => ajouter(e.target.files?.[0])} />
        <button onClick={() => (personne.trim() && accord ? fileRef.current?.click() : notify("Indique le nom de la personne et coche la case d'accord."))} disabled={envoi} className="rounded-lg bg-green-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">{envoi ? "Envoi…" : "＋ Ajouter un visage (vidéo ou photo)"}</button>
        {etat?.visages.length ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {etat.visages.map((v) => (
              <div key={v.id} onClick={() => setSel(v.id)} className={`cursor-pointer overflow-hidden rounded-xl border ${sel === v.id ? "border-green-500 ring-2 ring-green-500/40" : "border-zinc-800"}`}>
                <img src={`/api/avatar/visages/${v.id}/apercu`} alt="" className="aspect-[3/4] w-full bg-zinc-800 object-cover" />
                <div className="p-2 text-xs">
                  <div className="truncate font-medium">{v.nom}</div>
                  <div className="truncate text-zinc-500">{v.personne} · {v.video ? fmt(v.durationS) : "photo"}</div>
                  <div className="text-zinc-500">Accord noté le {new Date(v.accordLe * 1000).toLocaleDateString("fr-FR")}</div>
                  <button onClick={(e) => { e.stopPropagation(); retirer(v); }} className="mt-1 rounded border border-red-900 px-2 py-0.5 text-red-300">Retirer</button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-zinc-500">Aucun visage dans cette chaîne pour l'instant.</p>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-zinc-800 p-3">
        <h3 className="font-semibold">2. Ce qu'il dit</h3>
        <select value={son} onChange={(e) => { setSon(e.target.value); setFichierSon(null); }} className={inputCls}>
          <option value="">Choisir une voix du Labo ou un son de la bibliothèque…</option>
          {etat?.sons.map((s) => (
            <option key={`${s.kind}:${s.file}`} value={`${s.kind}:${s.file}`}>{s.kind === "voix" ? "🗣️" : "🎵"} {s.label}</option>
          ))}
        </select>
        {sonChoisi ? <audio src={sonChoisi.url} controls preload="none" className="w-full" /> : null}
        <label className="block cursor-pointer rounded-lg border border-dashed border-zinc-700 px-3 py-2 text-center text-sm text-zinc-300">
          {fichierSon ? `Son du PC : ${fichierSon.name}` : "ou un fichier son du PC (MP3, WAV, M4A)"}
          <input type="file" accept="audio/*,video/*" className="hidden" onChange={(e) => { setFichierSon(e.target.files?.[0] ?? null); setSon(""); }} />
        </label>
        <p className="text-xs text-zinc-500">Pour écrire un texte et le faire dire par une voix, passe par l'onglet « 🗣️ Voix » : la création apparaît ensuite dans cette liste. Voix seule de préférence, sans musique forte derrière. 10 minutes au plus.</p>
      </section>

      <section className="space-y-3 rounded-xl border border-zinc-800 p-3">
        <h3 className="font-semibold">3. Créer</h3>
        <button onClick={creer} disabled={!etat?.pret || enCours || !sel || (!son && !fichierSon)} className="w-full rounded-xl bg-green-500 px-4 py-3 font-semibold text-black disabled:opacity-40">{enCours && job?.kind === "creation" ? "Calcul en cours…" : "Créer l'avatar parlant"}</button>
        <p className="text-xs text-zinc-500">Sans carte graphique, compte environ une à trois minutes de calcul par minute de vidéo. Rehook ne redémarre pas pendant le calcul.</p>
        {fini ? (
          <div className="space-y-2 rounded-xl border border-green-600 p-3">
            <div className="text-sm font-medium">{fini.name}</div>
            <video src={fini.url} controls playsInline className="max-h-[60vh] w-full rounded-lg bg-black" />
            <div className="flex flex-wrap gap-2">
              <button onClick={() => sendToMontage({ source: { kind: "capture", id: fini.captureId }, name: fini.name, url: fini.url, durationS: fini.durationS })} className="rounded-xl bg-green-500 px-4 py-2 text-sm font-semibold text-black">✂️ Monter cette vidéo</button>
              <a href={fini.url} download className="rounded-xl border border-zinc-600 px-4 py-2 text-sm hover:bg-zinc-800">⬇️ Télécharger</a>
            </div>
          </div>
        ) : null}
      </section>
      <p className="text-[11px] text-zinc-500">Le modèle de synchronisation des lèvres est réservé à un usage personnel et non commercial. La bouche est refaite en petite taille : de près, elle est un peu moins nette que le reste du visage.</p>
    </div>
  );
};
